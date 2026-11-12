-- ===========================================================================
-- NetLodge — Migration 0047: Phase 8.3 corrected finding-fee business logic
-- ===========================================================================
-- Corrects the allocate_booking_finances RPC to match the authorized business
-- policy (Phase 8.3 §2):
--
-- A. First qualifying booking at a property:
--    - 10% finding fee applies.
--    - Eligible referrer → account 4000 (referrer_payable).
--    - No referrer → account 2100 (netlodge_finding_fee).
--    - Reason: initial_booking_referrer_reward / initial_booking_no_referrer_netlodge.
--
-- B. Same-property renewal/repeat booking (NO time limit):
--    - Finding fee is COMPLETELY WAIVED (zero).
--    - No finding-fee ledger entry to any account.
--    - The waived fee is credited to account 9000 (adjustment) to keep the
--      ledger balanced. The allocation summary records finding_fee_kobo = 0.
--    - Reason: same_property_repeat_finding_fee_waived.
--
-- C. Different-property booking:
--    - 10% finding fee applies.
--    - Entire 10% goes to NetLodge (account 2100) — NOT to any referrer.
--    - Reason: different_property_finding_fee_to_netlodge.
--
-- D. Referral attribution cannot override these rules.
--
-- Key changes from Phase 8.2:
--    1. Removed 12-month time limit — waiver is permanent.
--    2. Same-property repeat: finding fee = 0 (was: to NetLodge).
--    3. Different-property: finding fee to NetLodge regardless of referrer
--       (was: referrer could still get it).
--    4. Initial booking: referrer only gets fee if it's the student's
--       FIRST-EVER qualifying booking at ANY property (was: first at this
--       property, which allowed referrer to get fee at each new property).
--
-- PROD is not touched. TEST project ref: mmepornkpjfuvsmbzrlg.
-- ===========================================================================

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
  v_prev_same_property_count integer := 0;
  v_prev_any_property_count integer := 0;
  v_finding_fee_kobo bigint;
  v_finding_fee_account text;
  v_finding_fee_entry_type public.ledger_entry_type;
  v_finding_fee_description text;
  v_is_same_property_repeat boolean := false;
  v_is_different_property boolean := false;
  v_is_initial_booking boolean := false;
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

  -- =========================================================================
  -- §2: Finding-fee eligibility determination
  -- =========================================================================

  -- Check 1: Does the student have a previous QUALIFYING booking at the SAME property?
  -- Qualifying = status in confirmed/checked_in/occupied/checked_out/completed
  -- AND has a financial allocation (meaning it was paid and allocated).
  -- NO time limit — the waiver is permanent.
  select count(*) into v_prev_same_property_count
  from public.bookings b
  join public.booking_financial_allocations a on a.booking_id = b.id
  where b.student_id = v_booking.student_id
    and b.property_id = v_booking.property_id
    and b.id <> p_booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

  -- Check 2: Does the student have a previous QUALIFYING booking at ANY property?
  -- This determines if this is the student's FIRST-EVER booking (initial) or
  -- a different-property booking.
  select count(*) into v_prev_any_property_count
  from public.bookings b
  join public.booking_financial_allocations a on a.booking_id = b.id
  where b.student_id = v_booking.student_id
    and b.id <> p_booking_id
    and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

  -- Determine the finding-fee treatment.
  if v_prev_same_property_count > 0 then
    -- §2B: Same-property repeat → finding fee COMPLETELY WAIVED.
    v_is_same_property_repeat := true;
    v_finding_fee_kobo := 0;
    v_attribution_reason := 'same_property_repeat_finding_fee_waived';
    v_referrer := null;
    v_attributed := false;
  elsif v_prev_any_property_count > 0 then
    -- §2C: Different-property booking → 10% to NetLodge, NOT to referrer.
    v_is_different_property := true;
    v_finding_fee_kobo := v_cost.finding_fee_kobo;
    v_finding_fee_account := '2100';
    v_finding_fee_entry_type := 'finding_fee_attribution';
    v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (different property)';
    v_attribution_reason := 'different_property_finding_fee_to_netlodge';
    v_referrer := null;
    v_attributed := false;
  else
    -- §2A: Initial booking (first-ever qualifying booking at any property).
    v_is_initial_booking := true;
    v_finding_fee_kobo := v_cost.finding_fee_kobo;

    -- Check referral eligibility.
    if v_cost.referrer_user_id is not null then
      select id into v_referral_id
      from public.referrals
      where referred_user_id = v_booking.student_id
        and referrer_user_id = v_cost.referrer_user_id
        and status = 'qualified'
      order by attributed_at desc
      limit 1;
      if v_referral_id is not null then
        -- Self-referral check.
        if v_cost.referrer_user_id = v_booking.student_id then
          v_referrer := null;
          v_attributed := false;
          v_finding_fee_account := '2100';
          v_finding_fee_entry_type := 'finding_fee_attribution';
          v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (self-referral blocked)';
          v_attribution_reason := 'self_referral_blocked';
        else
          v_referrer := v_cost.referrer_user_id;
          v_attributed := true;
          v_finding_fee_account := '4000';
          v_finding_fee_entry_type := 'referrer_payable';
          v_finding_fee_description := 'Finding fee (10%) attributed to referrer';
          v_attribution_reason := 'initial_booking_referrer_reward';
        end if;
      else
        v_referrer := null;
        v_attributed := false;
        v_finding_fee_account := '2100';
        v_finding_fee_entry_type := 'finding_fee_attribution';
        v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (referral no longer qualified)';
        v_attribution_reason := 'referral_no_longer_qualified';
      end if;
    else
      v_referrer := null;
      v_attributed := false;
      v_finding_fee_account := '2100';
      v_finding_fee_entry_type := 'finding_fee_attribution';
      v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (no referrer)';
      v_attribution_reason := 'initial_booking_no_referrer_netlodge';
    end if;
  end if;

  -- =========================================================================
  -- Create the balanced ledger entries
  -- =========================================================================

  -- Debit payment_clearing for the FULL total received (includes finding fee
  -- even when waived — the student paid it, it's in the payment).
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

  -- Finding fee: depends on the determination above.
  if v_is_same_property_repeat then
    -- §2B: Finding fee WAIVED. Credit the waived amount to account 9000
    -- (adjustment) to keep the ledger balanced. This is NOT a finding-fee
    -- revenue entry — it's an adjustment that represents the waived fee.
    -- The allocation summary records finding_fee_kobo = 0.
    if v_cost.finding_fee_kobo > 0 then
      insert into public.financial_ledger_entries (
        transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
        account_code, credit_kobo, description, actor_user_id
      ) values (
        v_transaction_id, 'adjustment', 'booking', p_booking_id, p_booking_id, v_payment.id,
        '9000', v_cost.finding_fee_kobo, 'Finding fee waived (same-property repeat booking)', v_actor
      );
    end if;
  elsif v_finding_fee_kobo > 0 then
    -- §2A (initial) or §2C (different property): finding fee to the
    -- determined account (4000 for referrer, 2100 for NetLodge).
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, v_finding_fee_entry_type, 'booking', p_booking_id, p_booking_id, v_payment.id,
      v_finding_fee_account, v_finding_fee_kobo, v_finding_fee_description, v_actor
    );
  end if;

  -- Credit legal_fee_payable
  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (
      transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id,
      account_code, credit_kobo, description, actor_user_id
    ) values (
      v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id,
      '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor
    );
  end if;

  -- Credit caution_fee_liability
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
  -- For same-property repeats, finding_fee_kobo = 0 in the summary (waived),
  -- even though the cost snapshot had a non-zero finding fee.
  insert into public.booking_financial_allocations (
    booking_id, payment_attempt_id, transaction_id,
    rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo,
    referrer_user_id, referrer_attributed, allocation_snapshot
  ) values (
    p_booking_id, v_payment.id, v_transaction_id,
    v_cost.rent_kobo, v_cost.service_fee_kobo,
    case when v_is_same_property_repeat then 0 else v_cost.finding_fee_kobo end,
    v_cost.legal_fee_kobo, v_cost.caution_fee_kobo,
    case when v_is_same_property_repeat
         then v_cost.rent_kobo + v_cost.service_fee_kobo + 0 + v_cost.legal_fee_kobo + v_cost.caution_fee_kobo
         else v_cost.total_kobo end,
    v_referrer, v_attributed,
    jsonb_build_object(
      'cost_snapshot', row_to_json(v_cost),
      'attribution_reason', v_attribution_reason,
      'is_same_property_repeat', v_is_same_property_repeat,
      'is_different_property', v_is_different_property,
      'is_initial_booking', v_is_initial_booking,
      'prev_same_property_count', v_prev_same_property_count,
      'prev_any_property_count', v_prev_any_property_count,
      'finding_fee_waived', v_is_same_property_repeat,
      'finding_fee_charged', case when v_is_same_property_repeat then false else true end,
      'fee_rule_version', v_cost.fee_rule_version
    )
  );

  -- Record the immutable referral attribution snapshot.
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
      'attribution_reason', v_attribution_reason,
      'is_same_property_repeat', v_is_same_property_repeat,
      'is_different_property', v_is_different_property,
      'is_initial_booking', v_is_initial_booking,
      'finding_fee_waived', v_is_same_property_repeat
    )
  );

  -- §8: Transactional notification outbox.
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
      'finding_fee_waived', v_is_same_property_repeat
    )
  );

  return v_transaction_id;
end;
$$;

grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;
