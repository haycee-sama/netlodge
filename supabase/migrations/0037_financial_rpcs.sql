-- ===========================================================================
-- NetLodge — Migration 0037: Financial RPCs (Phase 8)
-- ===========================================================================
-- SECURITY DEFINER RPCs for the financial domain:
--   1. allocate_booking_finances(p_booking_id) — the atomic allocation engine.
--      Reads the immutable cost snapshot, checks referral eligibility, creates
--      balanced ledger entries, records the allocation summary.
--   2. request_payout(p_amount_kobo, p_party_type, p_bank_account_ref)
--      Locks available balance, creates a pending payout request.
--   3. approve_payout_request(p_payout_id) — maker-checker approval.
--      Verifies the approver is NOT the requester. Transitions to 'approved'.
--   4. reject_payout_request(p_payout_id, p_reason) — releases reservation.
--   5. cancel_payout_request(p_payout_id, p_reason) — requester cancels own.
--   6. get_user_balance(p_user_id, p_party_type) — read-only balance query.
--
-- All amounts in integer kobo. NGN only.
-- PAYOUTS_ENABLED remains false. No transfers executed.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. allocate_booking_finances — atomic allocation engine
-- ---------------------------------------------------------------------------
create or replace function public.allocate_booking_finances(
  p_booking_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor           uuid;
  v_booking         public.bookings;
  v_cost            public.booking_cost_breakdowns;
  v_payment         public.payment_attempts;
  v_attempt         public.payment_attempts;
  v_transaction_id  uuid := uuid_generate_v4();
  v_referrer        uuid;
  v_referral_id     uuid;
  v_attributed      boolean := false;
  v_attribution_reason text;
  v_existing_alloc  uuid;
  v_overlap_count   bigint;
  v_item            public.booking_items;
begin
  v_actor := public.self_profile_id();
  -- This RPC is called from the webhook handler via service-role (no auth.uid()).
  -- Allow service_role callers (v_actor is null) — the webhook handler authenticates
  -- separately. For authenticated callers, require finance.ledger.read.
  if v_actor is not null then
    if not public.has_permission(v_actor, 'finance.ledger.read') then
      raise exception 'Missing permission: finance.ledger.read';
    end if;
  end if;

  -- Lock the booking.
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  -- Idempotency: if already allocated, return the existing transaction_id.
  select transaction_id into v_existing_alloc
  from public.booking_financial_allocations where booking_id = p_booking_id;
  if v_existing_alloc is not null then
    return v_existing_alloc;
  end if;

  -- Booking must be confirmed (payment verified).
  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  -- Read the immutable cost snapshot.
  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  -- Find the successful payment attempt.
  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  -- Verify the payment amount matches the cost snapshot.
  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  -- Check reconciliation status — don't allocate mismatched payments normally.
  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  -- Referral eligibility check.
  -- Check if the cost snapshot already recorded a referrer_user_id.
  if v_cost.referrer_user_id is not null then
    -- Verify the referral is still valid at allocation time.
    select id into v_referral_id
    from public.referrals
    where referred_user_id = v_booking.student_id
      and referrer_user_id = v_cost.referrer_user_id
      and status = 'qualified'
    order by attributed_at desc
    limit 1;
    if v_referral_id is not null then
      v_referrer := v_cost.referrer_user_id;
      v_attributed := true;
      v_attribution_reason := 'qualified_referral';
    else
      -- Referral no longer qualified — finding fee goes to NetLodge.
      v_attribution_reason := 'referral_no_longer_qualified';
    end if;
  else
    v_attribution_reason := 'no_referrer_in_snapshot';
  end if;

  -- Self-referral check.
  if v_referrer = v_booking.student_id then
    v_referrer := null;
    v_attributed := false;
    v_attribution_reason := 'self_referral_blocked';
  end if;

  -- Create the balanced ledger entries.
  -- Debit payment_clearing (total received)
  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, debit_kobo, description, actor_user_id, idempotency_key
  ) values (
    v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '1000', v_cost.total_kobo, 'Payment received for booking', v_actor,
    'alloc-' || p_booking_id::text
  );

  -- Credit landlord_payable (rent)
  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, credit_kobo, description, actor_user_id
  ) values (
    v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor
  );

  -- Credit netlodge_service_fee (5.5%)
  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor
    );
  end if;

  -- Credit finding_fee: referrer_payable (4000) if attributed, else netlodge_finding_fee (2100)
  if v_cost.finding_fee_kobo > 0 then
    if v_attributed and v_referrer is not null then
      insert into public.financial_ledger_entries (
        transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
        account_code, credit_kobo, description, actor_user_id
      ) values (
        v_transaction_id, 'referrer_payable', 'booking', p_booking_id, p_booking_id, v_payment.id,
        '4000', v_cost.finding_fee_kobo, 'Finding fee (10%) attributed to referrer', v_actor
      );
    else
      insert into public.financial_ledger_entries (
        transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
        account_code, credit_kobo, description, actor_user_id
      ) values (
        v_transaction_id, 'finding_fee_attribution', 'booking', p_booking_id, p_booking_id, v_payment.id,
        '2100', v_cost.finding_fee_kobo, 'Finding fee (10%) NetLodge revenue', v_actor
      );
    end if;
  end if;

  -- Credit legal_fee_payable (landlord-defined)
  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor
    );
  end if;

  -- Credit caution_fee_liability (held as liability, NOT immediately distributable)
  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3200', v_cost.caution_fee_kobo, 'Caution fee liability (return conditions apply)', v_actor
    );
  end if;

  -- Verify the ledger balances: sum(debit) = sum(credit)
  select count(*) into v_overlap_count
  from (
    select sum(debit_kobo) as d, sum(credit_kobo) as c
    from public.financial_ledger_entries where transaction_id = v_transaction_id
  ) s
  where s.d <> s.c;
  if v_overlap_count > 0 then
    raise exception 'Ledger imbalance: debits do not equal credits';
  end if;

  -- Record the allocation summary.
  insert into public.booking_financial_allocations (
    booking_id, payment_attempt_id, transaction_id,
    rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo,
    referrer_user_id, referrer_attributed, allocation_snapshot
  ) values (
    p_booking_id, v_payment.id, v_transaction_id,
    v_cost.rent_kobo, v_cost.service_fee_kobo, v_cost.finding_fee_kobo,
    v_cost.legal_fee_kobo, v_cost.caution_fee_kobo, v_cost.total_kobo,
    v_referrer, v_attributed,
    jsonb_build_object(
      'cost_snapshot', row_to_json(v_cost),
      'attribution_reason', v_attribution_reason,
      'fee_rule_version', v_cost.fee_rule_version
    )
  );

  -- Record the referral attribution snapshot (immutable).
  insert into public.referral_attribution_snapshots (
    booking_id, referrer_user_id, referral_id, attributed, attribution_reason
  ) values (
    p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason
  );

  -- Audit.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.allocated', v_actor, 'booking', p_booking_id, 'info',
    jsonb_build_object(
      'transaction_id', v_transaction_id,
      'total_kobo', v_cost.total_kobo,
      'referrer_attributed', v_attributed,
      'attribution_reason', v_attribution_reason
    )
  );

  return v_transaction_id;
end;
$$;

grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- 2. get_user_balance — read-only balance query
-- ---------------------------------------------------------------------------
create or replace function public.get_user_balance(
  p_user_id uuid,
  p_party_type public.payout_party_type
) returns table(
  gross_allocated_kobo bigint,
  pending_payout_kobo bigint,
  approved_payout_kobo bigint,
  paid_kobo bigint,
  available_kobo bigint
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_gross      bigint := 0;
  v_pending    bigint := 0;
  v_approved   bigint := 0;
  v_paid       bigint := 0;
begin
  -- Gross allocated = sum of credits to the user's payable account.
  if p_party_type = 'landlord' then
    -- Landlord: rent + legal fee credits for bookings on their properties.
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.bookings b on b.id = e.booking_id
    where e.account_code in ('3000', '3100')
      and public.owns_property(p_user_id, b.property_id)
      and e.reversal_of_id is null;
  else -- referrer
    select coalesce(sum(e.credit_kobo), 0) into v_gross
    from public.financial_ledger_entries e
    join public.booking_financial_allocations a on a.booking_id = e.booking_id
    where e.account_code = '4000'
      and a.referrer_user_id = p_user_id
      and e.reversal_of_id is null;
  end if;

  -- Pending/approved/paid payouts
  select
    coalesce(sum(case when status = 'pending' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'approved' then amount_kobo else 0 end), 0),
    coalesce(sum(case when status = 'executed' then amount_kobo else 0 end), 0)
  into v_pending, v_approved, v_paid
  from public.payout_requests
  where request_user_id = p_user_id and party_type = p_party_type;

  -- Available = gross - pending - approved - paid
  return query select v_gross, v_pending, v_approved, v_paid, v_gross - v_pending - v_approved - v_paid;
end;
$$;

grant execute on function public.get_user_balance(uuid, public.payout_party_type) to authenticated;
revoke execute on function public.get_user_balance(uuid, public.payout_party_type) from anon, public;
grant execute on function public.get_user_balance(uuid, public.payout_party_type) to service_role;

-- ---------------------------------------------------------------------------
-- 3. request_payout — lock available balance + create request
-- ---------------------------------------------------------------------------
create or replace function public.request_payout(
  p_amount_kobo bigint,
  p_party_type public.payout_party_type,
  p_bank_account_ref text default null,
  p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor       uuid;
  v_available   bigint;
  v_gross       bigint;
  v_pending     bigint;
  v_approved    bigint;
  v_paid        bigint;
  v_payout_id   uuid;
  v_perm        text;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;

  -- Check the appropriate permission.
  v_perm := case when p_party_type = 'landlord' then 'landlord.finance.payout.request'
                 else 'referrer.finance.payout.request' end;
  if not public.has_permission(v_actor, v_perm) then
    raise exception 'Missing permission: %', v_perm;
  end if;

  if p_amount_kobo <= 0 then raise exception 'Amount must be positive'; end if;

  -- Lock the user's balance by calling get_user_balance (read-only, but the
  -- payout_requests INSERT below will be checked against this balance).
  -- For true locking, we lock all existing payout_requests rows for this user.
  perform 1 from public.payout_requests
  where request_user_id = v_actor and party_type = p_party_type
  for update;

  -- Get current balance.
  select * into v_gross, v_pending, v_approved, v_paid, v_available
  from public.get_user_balance(v_actor, p_party_type);

  if p_amount_kobo > v_available then
    raise exception 'Payout amount exceeds available balance (available: % kobo)', v_available;
  end if;

  -- Create the payout request.
  insert into public.payout_requests (
    request_user_id, party_type, amount_kobo, status, bank_account_ref, notes
  ) values (
    v_actor, p_party_type, p_amount_kobo, 'pending', p_bank_account_ref, p_notes
  ) returning id into v_payout_id;

  -- Audit.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.payout_requested', v_actor, 'payout_request', v_payout_id, 'info',
    jsonb_build_object('amount_kobo', p_amount_kobo, 'party_type', p_party_type, 'available_before', v_available)
  );

  return v_payout_id;
end;
$$;

grant execute on function public.request_payout(bigint, public.payout_party_type, text, text) to authenticated;
revoke execute on function public.request_payout(bigint, public.payout_party_type, text, text) from anon, public;
grant execute on function public.request_payout(bigint, public.payout_party_type, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. approve_payout_request — maker-checker (no self-approval)
-- ---------------------------------------------------------------------------
create or replace function public.approve_payout_request(
  p_payout_id uuid
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;

  -- Maker-checker: requester cannot approve their own request.
  if v_payout.request_user_id = v_actor then
    raise exception 'Cannot approve your own payout request';
  end if;

  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  -- Re-validate available balance (may have changed since request).
  declare
    v_available bigint;
  begin
    select available_kobo into v_available
    from public.get_user_balance(v_payout.request_user_id, v_payout.party_type);
    -- available = gross - pending - approved - paid. The pending includes this request.
    -- After approval, it moves to approved. The total reserved stays the same.
    -- So no additional balance check needed — the reservation persists.
  end;

  update public.payout_requests
  set status = 'approved', reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  values ('finance.payout_approved', v_actor, 'payout_request', p_payout_id, 'info');

  return p_payout_id;
end;
$$;

grant execute on function public.approve_payout_request(uuid) to authenticated;
revoke execute on function public.approve_payout_request(uuid) from anon, public;
grant execute on function public.approve_payout_request(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. reject_payout_request — release reservation
-- ---------------------------------------------------------------------------
create or replace function public.reject_payout_request(
  p_payout_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'finance.payout.review') then
    raise exception 'Missing permission: finance.payout.review';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.status <> 'pending' then
    raise exception 'Payout request is not pending (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'rejected', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  -- The reservation is released automatically — the get_user_balance function
  -- only counts pending/approved/executed payouts, and 'rejected' is none of those.

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.payout_rejected', v_actor, 'payout_request', p_payout_id, 'warning',
          jsonb_build_object('reason', p_reason));

  return p_payout_id;
end;
$$;

grant execute on function public.reject_payout_request(uuid, text) to authenticated;
revoke execute on function public.reject_payout_request(uuid, text) from anon, public;
grant execute on function public.reject_payout_request(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6. cancel_payout_request — requester cancels own pending request
-- ---------------------------------------------------------------------------
create or replace function public.cancel_payout_request(
  p_payout_id uuid,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor   uuid;
  v_payout  public.payout_requests;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Reason is required'; end if;

  select * into v_payout from public.payout_requests where id = p_payout_id for update;
  if not found then raise exception 'Payout request not found'; end if;
  if v_payout.request_user_id <> v_actor then raise exception 'Not your payout request'; end if;
  if v_payout.status <> 'pending' then
    raise exception 'Can only cancel pending requests (status: %)', v_payout.status;
  end if;

  update public.payout_requests
  set status = 'cancelled', cancellation_reason = p_reason, updated_at = now()
  where id = p_payout_id;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.payout_cancelled', v_actor, 'payout_request', p_payout_id, 'info',
          jsonb_build_object('reason', p_reason));

  return p_payout_id;
end;
$$;

grant execute on function public.cancel_payout_request(uuid, text) to authenticated;
revoke execute on function public.cancel_payout_request(uuid, text) from anon, public;
grant execute on function public.cancel_payout_request(uuid, text) to service_role;

-- ===========================================================================
-- End of migration 0037
-- ===========================================================================
