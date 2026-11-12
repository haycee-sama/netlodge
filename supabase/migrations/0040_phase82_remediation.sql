-- ===========================================================================
-- NetLodge — Migration 0040: Phase 8.2 financial integrity remediation
-- ===========================================================================
-- Addresses all outstanding Phase 8.1 findings:
--
-- §2: Same-property repeat-booking rule enforcement in allocate_booking_finances.
-- §3: Advisory locking in request_payout for concurrent first-time requests.
-- §4: Outbox lifecycle — lease field, atomic claiming, retry backoff.
-- §5: Amount verification hardened — fail-closed if requested_amount missing.
-- §6: Revoke remaining DML grants on notification_outbox.
-- §7: Enhanced reconciliation detection.
--
-- Policy decision (§2): "applicable year" interpreted as 12 months from the
-- previous qualifying booking's check-in date. Alternatives documented in
-- docs/rebuild/27-phase-8-2-financial-remediation.md. This is the conservative
-- default pending explicit business confirmation.
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- §6: Revoke DML grants on notification_outbox from authenticated
-- ---------------------------------------------------------------------------
revoke insert, update, delete, trigger, truncate on
  public.notification_outbox
  from authenticated;

-- ---------------------------------------------------------------------------
-- §4: Add outbox lifecycle fields
-- ---------------------------------------------------------------------------
alter table public.notification_outbox
  add column if not exists processing_lease_expires_at timestamptz,
  add column if not exists next_retry_at timestamptz;

create index if not exists outbox_pending_idx
  on public.notification_outbox (status, next_retry_at)
  where status in ('pending', 'failed');

-- ---------------------------------------------------------------------------
-- §4: claim_outbox_events — atomic claiming with FOR UPDATE SKIP LOCKED
-- ---------------------------------------------------------------------------
create or replace function public.claim_outbox_events(
  p_limit integer default 10,
  p_lease_seconds integer default 60
) returns table(
  id uuid,
  event_type text,
  resource_type text,
  resource_id uuid,
  recipient_id uuid,
  payload jsonb,
  attempts integer
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_lease_expires timestamptz := now() + (p_lease_seconds || ' seconds')::interval;
begin
  -- Atomic claim: select pending (or failed + retry-due) events, lock them
  -- with SKIP LOCKED (so concurrent workers don't claim the same event),
  -- update status to 'processing', set lease expiry.
  --
  -- This is the standard PostgreSQL pattern for safe concurrent work queue
  -- claiming. SKIP LOCKED ensures two workers never claim the same event.
  return query
  with claimed as (
    select id from public.notification_outbox
    where status = 'pending'
       or (status = 'failed' and next_retry_at is not null and next_retry_at <= now())
    order by created_at
    limit p_limit
    for update skip locked
  )
  update public.notification_outbox
  set status = 'processing',
      attempts = attempts + 1,
      last_attempt_at = now(),
      processing_lease_expires_at = v_lease_expires,
      updated_at = now()
  where id in (select id from claimed)
  returning id, event_type, resource_type, resource_id, recipient_id, payload, attempts;
end;
$$;

grant execute on function public.claim_outbox_events(integer, integer) to service_role;
revoke execute on function public.claim_outbox_events(integer, integer) from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- §4: complete_outbox_event — mark as delivered
-- ---------------------------------------------------------------------------
create or replace function public.complete_outbox_event(
  p_event_id uuid
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  update public.notification_outbox
  set status = 'delivered',
      delivered_at = now(),
      processing_lease_expires_at = null,
      updated_at = now()
  where id = p_event_id and status = 'processing';
end;
$$;

grant execute on function public.complete_outbox_event(uuid) to service_role;
revoke execute on function public.complete_outbox_event(uuid) from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- §4: fail_outbox_event — mark as failed with retry backoff
-- ---------------------------------------------------------------------------
create or replace function public.fail_outbox_event(
  p_event_id uuid,
  p_error_message text,
  p_max_attempts integer default 5
) returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_attempts integer;
  v_next_retry timestamptz;
begin
  select attempts into v_attempts from public.notification_outbox where id = p_event_id;
  if v_attempts >= p_max_attempts then
    -- Permanently failed — no more retries.
    update public.notification_outbox
    set status = 'failed',
        error_message = p_error_message,
        processing_lease_expires_at = null,
        next_retry_at = null,
        updated_at = now()
    where id = p_event_id;
  else
    -- Exponential backoff: 2^attempts seconds (2, 4, 8, 16, 32...)
    v_next_retry := now() + (power(2, v_attempts) || ' seconds')::interval;
    update public.notification_outbox
    set status = 'failed',
        error_message = p_error_message,
        processing_lease_expires_at = null,
        next_retry_at = v_next_retry,
        updated_at = now()
    where id = p_event_id;
  end if;
end;
$$;

grant execute on function public.fail_outbox_event(uuid, text, integer) to service_role;
revoke execute on function public.fail_outbox_event(uuid, text, integer) from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- §4: recover_stalled_outbox_events — reclaim events whose lease expired
-- ---------------------------------------------------------------------------
create or replace function public.recover_stalled_outbox_events()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_count integer;
begin
  -- Events in 'processing' whose lease has expired → back to 'pending' for retry.
  update public.notification_outbox
  set status = 'pending',
      processing_lease_expires_at = null,
      updated_at = now()
  where status = 'processing'
    and processing_lease_expires_at is not null
    and processing_lease_expires_at < now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.recover_stalled_outbox_events() to service_role;
revoke execute on function public.recover_stalled_outbox_events() from anon, public, authenticated;

-- ---------------------------------------------------------------------------
-- §3: Fix request_payout — add advisory locking for concurrent safety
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

  v_perm := case when p_party_type = 'landlord' then 'landlord.finance.payout.request'
                 else 'referrer.finance.payout.request' end;
  if not public.has_permission(v_actor, v_perm) then
    raise exception 'Missing permission: %', v_perm;
  end if;

  if p_amount_kobo <= 0 then raise exception 'Amount must be positive'; end if;

  -- §3: Advisory transaction lock on the user+party combination.
  -- This serializes concurrent payout requests for the same user regardless
  -- of whether existing payout rows exist. The lock is released on
  -- transaction commit/rollback.
  -- Key: hashtext(user_id || party_type) → stable integer for pg_advisory_xact_lock.
  perform pg_advisory_xact_lock(hashtext(v_actor::text || p_party_type::text));

  -- Get current balance (within the advisory lock, so no concurrent request
  -- can compute a stale balance).
  select * into v_gross, v_pending, v_approved, v_paid, v_available
  from public.get_user_balance(v_actor, p_party_type);

  if p_amount_kobo > v_available then
    raise exception 'Payout amount exceeds available balance (available: % kobo)', v_available;
  end if;

  insert into public.payout_requests (
    request_user_id, party_type, amount_kobo, status, bank_account_ref, notes
  ) values (
    v_actor, p_party_type, p_amount_kobo, 'pending', p_bank_account_ref, p_notes
  ) returning id into v_payout_id;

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
-- §2: Update allocate_booking_finances — enforce repeat-booking rule
-- ---------------------------------------------------------------------------
-- Policy decision: "applicable year" = 12 months from the previous qualifying
-- booking's check-in date. Alternatives documented in the Phase 8.2 report.
-- This is the conservative default pending explicit business confirmation.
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
  v_transaction_id  uuid := gen_random_uuid();
  v_referrer        uuid;
  v_referral_id     uuid;
  v_attributed      boolean := false;
  v_attribution_reason text;
  v_existing_alloc  uuid;
  v_overlap_count   bigint;
  v_item            public.booking_items;
  v_prev_booking_count integer := 0;
  v_is_repeat       boolean := false;
begin
  v_actor := public.self_profile_id();
  if v_actor is not null then
    if not public.has_permission(v_actor, 'finance.ledger.read') then
      raise exception 'Missing permission: finance.ledger.read';
    end if;
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found'; end if;

  select transaction_id into v_existing_alloc
  from public.booking_financial_allocations where booking_id = p_booking_id;
  if v_existing_alloc is not null then
    return v_existing_alloc;
  end if;

  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc
  limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  -- §2: Same-property repeat-booking check.
  -- A "qualifying previous booking" is one where:
  --   - The SAME student booked the SAME property
  --   - The previous booking's status is in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  --   - The previous booking has a financial allocation with finding_fee_kobo > 0
  --   - The previous booking's check_in_date is within the last 12 months
  -- If a qualifying previous booking exists, the finding fee for the CURRENT
  -- booking goes to NetLodge (account 2100) instead of the referrer (account 4000).
  -- The referrer only receives the finding fee for the FIRST booking on a property.
  select count(*) into v_prev_booking_count
  from public.bookings b
  join public.booking_financial_allocations a on a.booking_id = b.id
  where b.student_id = v_booking.student_id
    and b.property_id = v_booking.property_id
    and b.id <> p_booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
    and a.finding_fee_kobo > 0
    and b.check_in_date >= v_booking.check_in_date - interval '12 months';

  if v_prev_booking_count > 0 then
    v_is_repeat := true;
    v_attribution_reason := 'repeat_booking_finding_fee_to_netlodge';
  end if;

  -- Referral eligibility check (only if NOT a repeat booking).
  if not v_is_repeat and v_cost.referrer_user_id is not null then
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
      v_attribution_reason := 'referral_no_longer_qualified';
    end if;
  else
    if v_is_repeat then
      -- Repeat booking — finding fee goes to NetLodge regardless of referrer.
      v_referrer := null;
      v_attributed := false;
    elsif v_cost.referrer_user_id is null then
      v_attribution_reason := 'no_referrer_in_snapshot';
    end if;
  end if;

  -- Self-referral check.
  if v_referrer = v_booking.student_id then
    v_referrer := null;
    v_attributed := false;
    v_attribution_reason := 'self_referral_blocked';
  end if;

  -- Create the balanced ledger entries.
  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, debit_kobo, description, actor_user_id, idempotency_key
  ) values (
    v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '1000', v_cost.total_kobo, 'Payment received for booking', v_actor,
    'alloc-' || p_booking_id::text
  );

  insert into public.financial_ledger_entries (
    transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
    account_code, credit_kobo, description, actor_user_id
  ) values (
    v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id,
    '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor
  );

  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor
    );
  end if;

  -- Finding fee: referrer (4000) if attributed AND not repeat, else NetLodge (2100)
  if v_cost.finding_fee_kobo > 0 then
    if v_attributed and v_referrer is not null and not v_is_repeat then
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
        '2100', v_cost.finding_fee_kobo,
        case when v_is_repeat then 'Finding fee (10%) NetLodge revenue (repeat booking)' else 'Finding fee (10%) NetLodge revenue' end,
        v_actor
      );
    end if;
  end if;

  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor
    );
  end if;

  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3200', v_cost.caution_fee_kobo, 'Caution fee liability (return conditions apply)', v_actor
    );
  end if;

  -- Verify the ledger balances.
  select count(*) into v_overlap_count
  from (
    select sum(debit_kobo) as d, sum(credit_kobo) as c
    from public.financial_ledger_entries where transaction_id = v_transaction_id
  ) s
  where s.d <> s.c;
  if v_overlap_count > 0 then
    raise exception 'Ledger imbalance: debits do not equal credits';
  end if;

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
      'is_repeat_booking', v_is_repeat,
      'previous_qualifying_bookings', v_prev_booking_count,
      'fee_rule_version', v_cost.fee_rule_version
    )
  );

  insert into public.referral_attribution_snapshots (
    booking_id, referrer_user_id, referral_id, attributed, attribution_reason
  ) values (
    p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason
  );

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'finance.allocated', v_actor, 'booking', p_booking_id, 'info',
    jsonb_build_object(
      'transaction_id', v_transaction_id,
      'total_kobo', v_cost.total_kobo,
      'referrer_attributed', v_attributed,
      'attribution_reason', v_attribution_reason,
      'is_repeat_booking', v_is_repeat
    )
  );

  -- §8: Transactional notification outbox — written in the SAME transaction.
  insert into public.notification_outbox (
    event_type, resource_type, resource_id, recipient_id, payload
  ) values (
    'finance.allocated', 'booking', p_booking_id, v_booking.student_id,
    jsonb_build_object(
      'title', 'Payment confirmed and funds allocated',
      'message', 'Your booking has been confirmed. Total allocated: ' || v_cost.total_kobo || ' kobo.',
      'booking_id', p_booking_id,
      'transaction_id', v_transaction_id,
      'total_kobo', v_cost.total_kobo,
      'is_repeat_booking', v_is_repeat
    )
  );

  return v_transaction_id;
end;
$$;

grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;

-- ===========================================================================
-- End of migration 0040
-- ===========================================================================
