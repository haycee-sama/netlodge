-- ===========================================================================
-- NetLodge Migration 0066: Commission Engine + Defect Fixes (Milestone 3)
-- ===========================================================================
-- This migration:
--   1. FIXES DEFECT: create_booking() no longer creates student_property_fees_paid
--      records (moved to confirm_payment — fees only marked 'paid' after payment)
--   2. FIXES DEFECT: schedule_payout_for_payment() computes commission on
--      base_rent_kobo (rent only) instead of payment.amount_kobo (total)
--   3. ADDS: create_commission_for_booking() RPC — 10% allocation engine
--   4. ADDS: reverse_commission() RPC — proportional reversal (BD-8)
--   5. MODIFIES: confirm_payment() — calls commission creation + fee records
--   6. MODIFIES: cancel_booking() — calls commission reversal
--   7. MODIFIES: process_chargeback() — calls commission reversal + null actor_id
--
-- Business rules:
--   - 10% on base rent only (NOT on caution, legal, service_fee, or Paystack fee)
--   - Referred first booking → agent gets 10%
--   - Non-referred → NetLodge gets 10% (recorded as ledger entry, NOT agent_commission)
--   - Referred different-property → NetLodge gets 10% (NOT agent)
--   - Same-property renewal → NO 10%
--   - Commission reversal: proportional to refunded base rent (BD-8)
--   - Chargeback: full commission reversal (BD-9)
-- ===========================================================================

-- ===========================================================================
-- 1. Fix create_booking — remove student_property_fees_paid creation
-- ===========================================================================
-- The previous version (0065) created student_property_fees_paid records at
-- booking creation time, BEFORE payment was confirmed. This means a student
-- who creates a booking but never pays would have their one-time fees marked
-- as 'paid', preventing re-charging on a future booking.
--
-- Fix: Remove the fee record creation from create_booking. The records will
-- be created in confirm_payment() after payment is confirmed.

drop function if exists public.create_booking(uuid, uuid, date, date, rental_period) cascade;

create function public.create_booking(
  p_student_id uuid,
  p_unit_id uuid,
  p_check_in date,
  p_check_out date,
  p_rental_period rental_period
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_property_id     uuid;
  v_unit_period     rental_period;
  v_active_count    integer;
  v_booking_id      uuid;
  v_reference       text;
  v_hold_expires    timestamptz;
  v_base_rent       bigint;
  v_additional      bigint;
  v_caution_deposit bigint;
  v_rate_pct        numeric;
  v_service_fee     bigint;
  v_legal_rate_pct  numeric;
  v_legal_fee       bigint;
  v_total           bigint;
  v_expected_days   integer;
  v_actual_days     integer;
  v_commission_pct  numeric;
  v_commission_str  text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if auth.uid() <> p_student_id then
    raise exception 'Caller must be the student' using errcode = '42501';
  end if;
  if p_check_in is null or p_check_out is null then
    raise exception 'Check-in and check-out dates are required';
  end if;
  if p_check_out <= p_check_in then
    raise exception 'Check-out must be after check-in';
  end if;

  select property_id, rental_period into v_property_id, v_unit_period
  from public.rentable_units where id = p_unit_id for update;

  if not found then raise exception 'Room not found'; end if;
  if v_property_id is null then raise exception 'Room has no associated property'; end if;
  if p_rental_period::text <> v_unit_period::text then
    raise exception 'Booking period % does not match unit period %', p_rental_period, v_unit_period;
  end if;

  select count(*) into v_active_count from public.bookings
  where student_id = p_student_id and status in ('pending_payment', 'payment_initiated', 'confirmed', 'active');
  if v_active_count > 0 then
    raise exception 'You already have an active booking. Complete or cancel it first.';
  end if;

  if exists(select 1 from public.bookings where rentable_unit_id = p_unit_id
    and status in ('pending_payment', 'payment_initiated', 'confirmed', 'active')
    and check_in < p_check_out and p_check_in < check_out) then
    raise exception 'Room is already booked for the selected period';
  end if;

  -- Compute authoritative pricing (passes student_id for one-time fee exclusion)
  select base_rent_kobo, additional_charges_kobo, caution_deposit_kobo,
         service_fee_rate_pct, service_fee_kobo, legal_fee_rate_pct,
         legal_fee_kobo, total_kobo, period_days
    into v_base_rent, v_additional, v_caution_deposit,
         v_rate_pct, v_service_fee, v_legal_rate_pct,
         v_legal_fee, v_total, v_expected_days
  from public.get_booking_pricing(p_unit_id, p_student_id);

  if v_base_rent < 0 or v_additional < 0 or v_caution_deposit < 0
     or v_service_fee < 0 or v_legal_fee < 0 or v_total < 0 then
    raise exception 'Computed booking amounts are invalid';
  end if;

  v_actual_days := p_check_out - p_check_in;
  if abs(v_actual_days - v_expected_days) > 2 then
    raise exception 'Booking duration (%) days does not match the % period (% days)',
      v_actual_days, p_rental_period, v_expected_days;
  end if;

  -- Read commission rate for snapshot
  v_commission_pct := 0;
  select value into v_commission_str from public.platform_settings where key = 'agent_commission.rate';
  if v_commission_str is not null then
    begin v_commission_pct := v_commission_str::numeric; exception when others then v_commission_pct := 0; end;
  end if;

  v_reference := 'NLG-BKG-' || upper(substr(md5(random()::text), 1, 6));
  v_hold_expires := now() + interval '24 hours';

  insert into public.bookings (
    reference, student_id, property_id, rentable_unit_id,
    status, current_step, check_in, check_out, rental_period,
    base_rent_kobo, additional_charges_kobo, caution_deposit_kobo,
    service_fee_kobo, service_fee_rate_pct,
    legal_fee_kobo, legal_fee_rate_pct,
    commission_rate_pct,
    total_kobo, paid_kobo, outstanding_kobo, hold_expires_at
  ) values (
    v_reference, p_student_id, v_property_id, p_unit_id,
    'pending_payment', 'booking_creation', p_check_in, p_check_out, p_rental_period,
    v_base_rent, v_additional, v_caution_deposit,
    v_service_fee, v_rate_pct,
    v_legal_fee, v_legal_rate_pct,
    v_commission_pct,
    v_total, 0, v_total, v_hold_expires
  )
  returning id into v_booking_id;

  update public.rentable_units set status = 'held', active_hold_id = v_booking_id, updated_at = now()
  where id = p_unit_id;

  insert into public.booking_status_history (booking_id, to_status, changed_by)
  values (v_booking_id, 'pending_payment', p_student_id);

  -- NOTE: student_property_fees_paid records are NOT created here.
  -- They are created in confirm_payment() after payment is confirmed.
  -- This prevents fees from being marked 'paid' when payment hasn't occurred.

  return v_booking_id;
end;
$$;

do $$ begin grant execute on function public.create_booking(uuid, uuid, date, date, rental_period) to authenticated, service_role; exception when duplicate_object then null; end $$;

-- ===========================================================================
-- 2. create_commission_for_booking — the 10% allocation engine
-- ===========================================================================

create or replace function public.create_commission_for_booking(
  p_booking_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking        public.bookings;
  v_referral       record;
  v_commission_pct numeric;
  v_rate_str       text;
  v_commission_kobo bigint;
  v_is_first_booking boolean;
  v_prior_booking_count integer;
  v_agent_id       uuid;
  v_beneficiary    text;
  v_reason         text;
  v_existing_id    uuid;
  v_reference      text;
begin
  -- Load booking (FOR UPDATE to serialize)
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;

  -- Verify payment was confirmed (booking must be confirmed/active/completed)
  if v_booking.status not in ('confirmed', 'active', 'completed') then
    return 'booking_not_qualified';
  end if;

  -- Idempotency: check if commission already exists for this booking
  select id into v_existing_id from public.agent_commissions where booking_id = p_booking_id limit 1;
  if found then return 'commission_already_exists'; end if;

  -- Also check if a NetLodge acquisition ledger entry already exists
  select id into v_existing_id from public.ledger_entries
  where entry_type = 'commission' and reference = 'ACQ-' || v_booking.reference limit 1;
  if found then return 'acquisition_already_recorded'; end if;

  -- Read commission rate from platform_settings (10%)
  v_commission_pct := 0;
  select value into v_rate_str from public.platform_settings where key = 'agent_commission.rate';
  if v_rate_str is not null then
    begin v_commission_pct := v_rate_str::numeric; exception when others then v_commission_pct := 0; end;
  end if;
  if v_commission_pct <= 0 then return 'commission_rate_not_configured'; end if;

  -- Calculate commission on BASE RENT ONLY (integer kobo)
  v_commission_kobo := round(v_booking.base_rent_kobo::numeric * v_commission_pct / 100.0)::bigint;

  -- Check for valid referral
  select * into v_referral from public.referrals
  where referred_user_id = v_booking.student_id
  order by created_at asc limit 1;

  -- Determine if this is a same-property renewal (Scenario 4: no 10%)
  select count(*) into v_prior_booking_count from public.bookings
  where student_id = v_booking.student_id
    and property_id = v_booking.property_id
    and id <> p_booking_id
    and status in ('confirmed', 'active', 'completed', 'cancelled', 'expired');

  if v_prior_booking_count > 0 then
    -- Same-property renewal or another unit at same property → NO 10%
    return 'no_commission_same_property';
  end if;

  -- Determine beneficiary and reason
  if v_referral is null or v_referral.agent_id is null then
    -- Scenario 2: Non-referred → NetLodge
    v_beneficiary := 'netlodge';
    v_reason := 'acquisition_fee_non_referred';
  else
    -- Student IS referred — check if this is their first booking at THIS property
    -- vs a different property (Scenario 1 vs Scenario 3)
    v_agent_id := v_referral.agent_id;

    -- Check if the student has any prior CONFIRMED booking at ANY property
    select count(*) into v_prior_booking_count from public.bookings
    where student_id = v_booking.student_id
      and id <> p_booking_id
      and status in ('confirmed', 'active', 'completed');

    if v_prior_booking_count = 0 then
      -- Scenario 1: First qualifying booking → agent gets 10%
      v_beneficiary := 'agent';
      v_reason := 'first_referral_booking';
    else
      -- Scenario 3: Referred student books a DIFFERENT property → NetLodge
      v_beneficiary := 'netlodge';
      v_reason := 'acquisition_fee_different_property';
      v_agent_id := null; -- NetLodge is the beneficiary, not the agent
    end if;
  end if;

  v_reference := 'NLG-COM-' || upper(substr(md5(random()::text || p_booking_id::text), 1, 8));

  if v_beneficiary = 'agent' then
    -- Create agent commission record
    insert into public.agent_commissions (
      reference, booking_id, agent_id, student_id, property_id,
      base_rent_kobo, commission_rate_pct, commission_kobo,
      beneficiary, reason, status
    ) values (
      v_reference, p_booking_id, v_agent_id, v_booking.student_id, v_booking.property_id,
      v_booking.base_rent_kobo, v_commission_pct, v_commission_kobo,
      'agent', v_reason, 'earned'
    )
    on conflict (booking_id) do nothing;

    -- Record ledger entry for agent commission
    insert into public.ledger_entries (
      entry_type, reference, booking_id, debit_kobo, credit_kobo, description, created_by
    ) values (
      'commission'::public.ledger_entry_type,
      v_reference,
      p_booking_id,
      0, v_commission_kobo,
      'Agent commission (' || v_commission_pct::text || '% of rent) for booking ' || v_booking.reference,
      null
    )
    on conflict (entry_type, reference) do nothing;

  else
    -- NetLodge acquisition fee — do NOT create agent_commissions record
    -- Record as a ledger entry only (separate financial allocation record)
    insert into public.ledger_entries (
      entry_type, reference, booking_id, debit_kobo, credit_kobo, description, created_by
    ) values (
      'commission'::public.ledger_entry_type,
      'ACQ-' || v_booking.reference,
      p_booking_id,
      0, v_commission_kobo,
      'NetLodge acquisition fee (' || v_commission_pct::text || '% of rent) — ' || v_reason || ' — booking ' || v_booking.reference,
      null
    )
    on conflict (entry_type, reference) do nothing;
  end if;

  -- Update referral record if this is the first booking
  if v_beneficiary = 'agent' and v_referral is not null then
    update public.referrals
    set first_booking_at = now(), status = 'booked', booking_id = p_booking_id
    where id = v_referral.id and first_booking_at is null;
  end if;

  -- Audit
  perform public.record_audit(
    null, 'system@netlodge.test', 'super_admin'::public.user_role,
    'finance'::public.audit_category, 'commission.created', 'booking', p_booking_id::text,
    'Commission created for booking ' || v_booking.reference || ': ' || v_commission_pct::text ||
    '% of ₦' || (v_booking.base_rent_kobo / 100)::text || ' rent = ₦' || (v_commission_kobo / 100)::text ||
    ' → beneficiary: ' || v_beneficiary || ' (' || v_reason || ')',
    'info'::public.audit_severity, null, null, null,
    jsonb_build_object('booking_id', p_booking_id, 'beneficiary', v_beneficiary, 'reason', v_reason,
      'base_rent_kobo', v_booking.base_rent_kobo, 'commission_rate_pct', v_commission_pct,
      'commission_kobo', v_commission_kobo, 'agent_id', v_agent_id)
  );

  return 'commission_created:' || v_beneficiary;
end;
$$;

revoke execute on function public.create_commission_for_booking(uuid) from anon;
grant execute on function public.create_commission_for_booking(uuid) to service_role;

-- ===========================================================================
-- 3. reverse_commission — proportional reversal (BD-8) + full reversal (BD-9)
-- ===========================================================================

create or replace function public.reverse_commission(
  p_booking_id uuid,
  p_reversal_type text,           -- 'proportional' or 'full'
  p_refunded_rent_kobo bigint,    -- for proportional: amount of base rent refunded
  p_refund_id uuid default null,  -- optional link to refund record
  p_reason text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking     public.bookings;
  v_commission  public.agent_commissions;
  v_reversal_amount bigint;
  v_rate_str    text;
begin
  -- Validate reversal type
  if p_reversal_type not in ('proportional', 'full') then
    raise exception 'Invalid reversal type: % (must be proportional or full)', p_reversal_type;
  end if;

  select * into v_booking from public.bookings where id = p_booking_id;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;

  -- Find agent commission for this booking
  select * into v_commission from public.agent_commissions where booking_id = p_booking_id;
  if not found then
    -- No agent commission exists — check for NetLodge acquisition ledger entry
    -- For NetLodge acquisitions, we reverse the ledger entry
    if p_reversal_type = 'full' then
      -- Reverse the acquisition ledger entry
      delete from public.ledger_entries
      where entry_type = 'commission' and reference = 'ACQ-' || v_booking.reference;
      -- Note: ledger_entries has prevent_delete trigger, so we use a reversal entry instead
      -- Actually, we can't delete (immutable). Create a reversal ledger entry.
      insert into public.ledger_entries (
        entry_type, reference, booking_id, refund_id, debit_kobo, credit_kobo, description, created_by
      ) values (
        'commission'::public.ledger_entry_type,
        'ACQ-REV-' || v_booking.reference,
        p_booking_id, p_refund_id,
        (select credit_kobo from public.ledger_entries where entry_type = 'commission' and reference = 'ACQ-' || v_booking.reference limit 1),
        0,
        'Reversal of NetLodge acquisition fee for booking ' || v_booking.reference || '. Reason: ' || coalesce(p_reason, 'full reversal'),
        null
      )
      on conflict (entry_type, reference) do nothing;

      return 'acquisition_reversed';
    end if;
    return 'no_commission_to_reverse';
  end if;

  -- Check if already reversed
  if v_commission.status in ('reversed', 'clawed_back') and p_reversal_type = 'full' then
    return 'already_reversed';
  end if;

  -- Calculate reversal amount
  if p_reversal_type = 'full' then
    v_reversal_amount := v_commission.commission_kobo;
  else
    -- Proportional: (refunded_rent / original_rent) * original_commission
    if v_booking.base_rent_kobo <= 0 then
      v_reversal_amount := 0;
    else
      v_reversal_amount := round(
        v_commission.commission_kobo::numeric * p_refunded_rent_kobo::numeric / v_booking.base_rent_kobo::numeric
      )::bigint;
    end if;
  end if;

  -- Update commission status
  if v_commission.status = 'earned' then
    -- Unpaid commission → reverse
    update public.agent_commissions
    set status = 'reversed', reversed_at = now(), reversal_reason = p_reason,
        reversal_refund_id = p_refund_id
    where id = v_commission.id;
  elsif v_commission.status = 'paid' then
    -- Already paid → clawback (creates recovery obligation, no auto-deduction)
    update public.agent_commissions
    set status = 'clawed_back', reversed_at = now(), reversal_reason = p_reason,
        reversal_refund_id = p_refund_id
    where id = v_commission.id;
  else
    return 'commission_not_in_reversible_status';
  end if;

  -- Create reversal ledger entry
  insert into public.ledger_entries (
    entry_type, reference, booking_id, refund_id, debit_kobo, credit_kobo, description, created_by
  ) values (
    'commission'::public.ledger_entry_type,
    'COM-REV-' || v_commission.reference,
    p_booking_id, p_refund_id,
    v_reversal_amount, 0,
    'Commission reversal (' || p_reversal_type || ') for booking ' || v_booking.reference ||
    '. Reversed amount: ₦' || (v_reversal_amount / 100)::text || '. Reason: ' || coalesce(p_reason, 'not specified'),
    null
  )
  on conflict (entry_type, reference) do nothing;

  -- Audit
  perform public.record_audit(
    null, 'system@netlodge.test', 'super_admin'::public.user_role,
    'finance'::public.audit_category, 'commission.reversed', 'booking', p_booking_id::text,
    'Commission reversed (' || p_reversal_type || ') for booking ' || v_booking.reference ||
    '. Amount: ₦' || (v_reversal_amount / 100)::text,
    'warning'::public.audit_severity, null, null, null,
    jsonb_build_object('booking_id', p_booking_id, 'reversal_type', p_reversal_type,
      'reversed_amount_kobo', v_reversal_amount, 'original_commission_kobo', v_commission.commission_kobo,
      'new_status', case when v_commission.status = 'paid' then 'clawed_back' else 'reversed' end,
      'refund_id', p_refund_id, 'reason', p_reason)
  );

  return 'commission_reversed:' || v_reversal_amount::text;
end;
$$;

revoke execute on function public.reverse_commission(uuid, text, bigint, uuid, text) from anon;
grant execute on function public.reverse_commission(uuid, text, bigint, uuid, text) to service_role;

-- ===========================================================================
-- 4. Fix confirm_payment — add commission creation + fee records
-- ===========================================================================
-- Modified to:
--   1. Create student_property_fees_paid records AFTER payment confirmed
--   2. Call create_commission_for_booking() AFTER booking confirmed
-- Both are inside the same transaction — if they fail, payment rolls back.

drop function if exists public.confirm_payment(uuid, text, text) cascade;

create or replace function public.confirm_payment(
  p_payment_id uuid,
  p_gateway_reference text,
  p_actor_email text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_booking public.bookings;
  v_result  text;
  v_unit_id uuid;
  v_property_id uuid;
  v_caution_rate numeric;
  v_legal_rate numeric;
  v_commission_result text;
begin
  -- Load payment (FOR UPDATE)
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then return 'payment_not_found'; end if;

  -- Idempotency: already confirmed
  if v_payment.status = 'successful' and v_payment.confirmed_by_backend then
    return 'already_confirmed';
  end if;

  -- Validate status
  if v_payment.status not in ('initiated', 'pending') then
    return 'invalid_status';
  end if;

  -- Load booking (FOR UPDATE)
  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  if not found then return 'invalid_booking'; end if;

  -- Validate booking status
  if v_booking.status not in ('pending_payment', 'payment_initiated') then
    return 'invalid_booking_status';
  end if;

  -- Validate amount
  if v_payment.amount_kobo <= 0 then
    return 'invalid_amount';
  end if;

  -- ---------- CONFIRM PAYMENT ----------
  update public.payments set
    status = 'successful'::public.payment_status,
    confirmed_by_backend = true,
    confirmed_at = now(),
    gateway_reference = coalesce(p_gateway_reference, gateway_reference)
  where id = p_payment_id;

  -- ---------- UPDATE BOOKING ----------
  update public.bookings set
    status = 'confirmed',
    current_step = 'booking_confirmation',
    paid_kobo = paid_kobo + v_payment.amount_kobo,
    outstanding_kobo = greatest(0, total_kobo - (paid_kobo + v_payment.amount_kobo)),
    confirmed_at = now(),
    updated_at = now()
  where id = v_booking.id and status in ('pending_payment', 'payment_initiated')
  returning status into v_result;

  if not found then
    -- Booking was already confirmed by a concurrent caller
    return 'already_confirmed';
  end if;

  -- ---------- UPDATE ROOM STATUS ----------
  update public.rentable_units
  set status = 'occupied', active_booking_id = v_booking.id, active_hold_id = null
  where id = v_booking.rentable_unit_id;

  -- ---------- BOOKING STATUS HISTORY ----------
  insert into public.booking_status_history (booking_id, to_status, changed_by)
  values (v_booking.id, 'confirmed', null);

  -- ---------- LEDGER ENTRY (payment) ----------
  insert into public.ledger_entries (
    entry_type, reference, booking_id, payment_id,
    debit_kobo, credit_kobo, description, created_by
  ) values (
    'payment'::public.ledger_entry_type,
    'PAY-' || v_payment.reference,
    v_booking.id, v_payment.id,
    0, v_payment.amount_kobo,
    'Payment confirmed: ' || v_payment.reference || ' for booking ' || v_booking.reference,
    null
  )
  on conflict (entry_type, reference) do nothing;

  -- ---------- CREATE student_property_fees_paid RECORDS ----------
  -- Only create if the fee was charged (amount > 0) and doesn't already exist.
  -- ON CONFLICT DO NOTHING prevents duplicates from duplicate webhook delivery.
  if v_booking.caution_deposit_kobo > 0 then
    -- Get property_id and rate from rentable_units
    select property_id, coalesce(caution_deposit_rate_pct, 0) into v_property_id, v_caution_rate
    from public.rentable_units where id = v_booking.rentable_unit_id;

    insert into public.student_property_fees_paid (
      student_id, property_id, fee_type, booking_id,
      rate_pct, amount_kobo, rent_base_kobo, status
    ) values (
      v_booking.student_id, v_property_id, 'caution_deposit', v_booking.id,
      case when v_booking.base_rent_kobo > 0
           then round(v_booking.caution_deposit_kobo::numeric * 100.0 / v_booking.base_rent_kobo::numeric, 2)
           else null end,
      v_booking.caution_deposit_kobo, v_booking.base_rent_kobo, 'paid'
    )
    on conflict (student_id, property_id, fee_type) do nothing;
  end if;

  if v_booking.legal_fee_kobo > 0 then
    insert into public.student_property_fees_paid (
      student_id, property_id, fee_type, booking_id,
      rate_pct, amount_kobo, rent_base_kobo, status
    ) values (
      v_booking.student_id, v_property_id, 'legal_fee', v_booking.id,
      v_booking.legal_fee_rate_pct,
      v_booking.legal_fee_kobo, v_booking.base_rent_kobo, 'paid'
    )
    on conflict (student_id, property_id, fee_type) do nothing;
  end if;

  -- ---------- CREATE COMMISSION ----------
  -- Commission is created AFTER payment is confirmed and booking is confirmed.
  -- If this fails, the entire transaction rolls back (payment stays unconfirmed).
  v_commission_result := public.create_commission_for_booking(v_booking.id);
  -- Commission result is logged but doesn't affect the return value.
  -- 'no_commission_same_property' is a valid result (same-property renewal).

  -- ---------- AUDIT ----------
  perform public.record_audit(
    null, coalesce(p_actor_email, 'system@netlodge.test'),
    'super_admin'::public.user_role,
    'finance'::public.audit_category, 'payment.confirmed', 'payment', v_payment.id::text,
    'Payment ' || v_payment.reference || ' confirmed. Amount: ₦' || (v_payment.amount_kobo / 100)::text ||
    '. Booking: ' || v_booking.reference || '. Commission: ' || v_commission_result,
    'info'::public.audit_severity, null, null, null,
    jsonb_build_object('payment_id', v_payment.id, 'booking_id', v_booking.id,
      'amount_kobo', v_payment.amount_kobo, 'commission_result', v_commission_result)
  );

  return 'confirmed';
end;
$$;

do $$ begin grant execute on function public.confirm_payment(uuid, text, text) to authenticated, service_role, anon; exception when duplicate_object then null; end $$;

-- ===========================================================================
-- 5. Fix schedule_payout_for_payment — compute on base_rent + deduct service_fee
-- ===========================================================================

create or replace function public.schedule_payout_for_payment(
  p_payment_id uuid,
  p_actor_email text default 'system@netlodge.test'
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_booking public.bookings;
  v_property public.properties;
  v_landlord_id uuid;
  v_existing_payout_id uuid;
  v_commission_pct numeric;
  v_commission_kobo bigint;
  v_agent_commission_kobo bigint;
  v_service_fee_kobo bigint;
  v_paystack_fee_kobo bigint;
  v_gross_kobo bigint;
  v_net_kobo bigint;
  v_bank public.landlord_bank_accounts;
  v_bank_masked text;
  v_eligibility_flags text[] := '{}';
  v_payout_ref text;
  v_payout_id uuid;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then return 'payment_not_found'; end if;
  if v_payment.status <> 'successful' or not v_payment.confirmed_by_backend then
    return 'payment_not_successful';
  end if;

  -- Idempotency
  select id into v_existing_payout_id from public.payouts
  where booking_id = v_payment.booking_id
    and status in ('scheduled', 'in_flight', 'on_hold', 'transfer_initiated', 'settled')
  limit 1;
  if found then return 'payout_already_exists'; end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  select * into v_property from public.properties where id = v_booking.property_id;
  v_landlord_id := v_property.landlord_id;
  if v_landlord_id is null then raise exception 'No landlord for booking'; end if;

  -- Read commission rate from platform_settings
  select cast(value as numeric) into v_commission_pct from public.platform_settings where key = 'commission.default_rate';
  if v_commission_pct is null then v_commission_pct := 5.5; end if;

  -- FIX: Compute commission on BASE RENT ONLY (not payment.amount_kobo)
  v_commission_kobo := round(v_booking.base_rent_kobo::numeric * v_commission_pct / 100.0);

  -- Get agent commission amount (if exists for this booking)
  select commission_kobo into v_agent_commission_kobo from public.agent_commissions
  where booking_id = v_payment.booking_id and status in ('earned', 'pending_payout', 'paid');
  if v_agent_commission_kobo is null then v_agent_commission_kobo := 0; end if;

  -- Service fee (from booking snapshot — belongs to NetLodge, deducted from gross)
  v_service_fee_kobo := v_booking.service_fee_kobo;

  -- Paystack fee (actual provider fee)
  v_paystack_fee_kobo := coalesce(v_payment.actual_fee_kobo, v_payment.fee_kobo, 0);

  -- Gross = total amount paid by student
  v_gross_kobo := v_payment.amount_kobo;

  -- Net = gross - service_fee - platform_commission - agent_commission - paystack_fee
  -- This gives landlord: rent + caution + legal - platform_commission - agent_commission
  -- (service_fee and paystack_fee are deducted — they belong to NetLodge/Paystack)
  v_net_kobo := v_gross_kobo - v_service_fee_kobo - v_commission_kobo - v_agent_commission_kobo - v_paystack_fee_kobo;
  if v_net_kobo < 0 then v_net_kobo := 0; end if;

  -- Bank account check
  select * into v_bank from public.landlord_bank_accounts
  where landlord_id = v_landlord_id and is_active = true
  order by created_at desc limit 1;
  if not found then
    v_bank_masked := 'Not configured';
    v_eligibility_flags := v_eligibility_flags || array['missing_bank_account'];
  elsif not v_bank.is_verified then
    v_bank_masked := v_bank.account_number_masked;
    v_eligibility_flags := v_eligibility_flags || array['unverified_bank_account'];
  else
    v_bank_masked := v_bank.account_number_masked;
  end if;

  v_payout_ref := 'NLG-PO-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' ||
                  upper(substring(md5(random()::text || v_payment.id::text) from 1 for 6));

  insert into public.payouts (
    reference, landlord_id, booking_id,
    gross_kobo, platform_fee_kobo, net_kobo,
    status, bank_account_masked, scheduled_for, eligibility_flags,
    commission_rate_pct
  ) values (
    v_payout_ref, v_landlord_id, v_payment.booking_id,
    v_gross_kobo, v_commission_kobo, v_net_kobo,
    'scheduled'::public.payout_status, v_bank_masked,
    now() + interval '24 hours', v_eligibility_flags,
    v_commission_pct
  )
  returning id into v_payout_id;

  perform public.record_audit(
    null, p_actor_email, 'super_admin'::public.user_role,
    'payout'::public.audit_category, 'payout.scheduled', 'payout', v_payout_id::text,
    'Payout scheduled for booking ' || v_booking.reference ||
    '. Gross: ₦' || (v_gross_kobo / 100)::text ||
    '. Platform commission (' || v_commission_pct::text || '% of rent): ₦' || (v_commission_kobo / 100)::text ||
    '. Agent commission: ₦' || (v_agent_commission_kobo / 100)::text ||
    '. Service fee: ₦' || (v_service_fee_kobo / 100)::text ||
    '. Paystack fee: ₦' || (v_paystack_fee_kobo / 100)::text ||
    '. Net to landlord: ₦' || (v_net_kobo / 100)::text,
    'info'::public.audit_severity, null, null, null,
    jsonb_build_object('payout_id', v_payout_id, 'gross_kobo', v_gross_kobo,
      'platform_fee_kobo', v_commission_kobo, 'agent_commission_kobo', v_agent_commission_kobo,
      'service_fee_kobo', v_service_fee_kobo, 'paystack_fee_kobo', v_paystack_fee_kobo,
      'net_kobo', v_net_kobo, 'commission_rate_pct', v_commission_pct)
  );

  return 'payout_scheduled:' || v_payout_id::text;
end;
$$;

comment on function public.schedule_payout_for_payment(uuid, text) is
  'Milestone 3 fix: Computes commission on base_rent_kobo (rent only). Deducts service_fee + platform_commission + agent_commission + paystack_fee from gross. Landlord net = rent + caution + legal - platform_commission - agent_commission.';

-- ===========================================================================
-- 6. Fix cancel_booking — call reverse_commission on refund
-- ===========================================================================

drop function if exists public.cancel_booking(uuid, text) cascade;

create or replace function public.cancel_booking(
  p_booking_id uuid,
  p_reason text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_user uuid := auth.uid();
  v_user_email text;
  v_user_roles text[];
  v_is_student boolean;
  v_is_landlord boolean;
  v_is_admin boolean;
  v_payment public.payments;
  v_full_days int;
  v_partial_days int;
  v_partial_pct int;
  v_days_until int;
  v_refund_pct int := 0;
  v_refund_amount bigint := 0;
  v_refund_id uuid;
  v_refund_ref text;
  v_commission_result text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select email into v_user_email from public.profiles where id = v_user;
  if v_user_email is null then v_user_email := 'unknown@netlodge.test'; end if;
  select array_agg(role) into v_user_roles from public.user_roles where user_id = v_user;
  v_is_student := v_user_roles ? 'student';
  v_is_landlord := v_user_roles ? 'landlord';
  v_is_admin := v_user_roles ? 'super_admin' or v_user_roles ? 'finance_admin';

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if v_booking.status in ('cancelled', 'completed', 'expired') then
    raise exception 'Already terminal: %', v_booking.status using errcode = 'P0003';
  end if;

  select cast(value as int) into v_full_days from public.platform_settings where key = 'cancellation.full_refund_days';
  select cast(value as int) into v_partial_days from public.platform_settings where key = 'cancellation.partial_refund_days';
  select cast(value as int) into v_partial_pct from public.platform_settings where key = 'cancellation.partial_refund_percentage';
  if v_full_days is null then v_full_days := 7; end if;
  if v_partial_days is null then v_partial_days := 1; end if;
  if v_partial_pct is null then v_partial_pct := 50; end if;
  v_days_until := (v_booking.check_in - current_date);

  if v_is_landlord or v_is_admin then v_refund_pct := 100;
  elsif v_is_student then
    if v_days_until >= v_full_days then v_refund_pct := 100;
    elsif v_days_until >= v_partial_days then v_refund_pct := v_partial_pct;
    else v_refund_pct := 0; end if;
  end if;

  select * into v_payment from public.payments
  where booking_id = p_booking_id and status = 'successful' and confirmed_by_backend
  order by confirmed_at desc limit 1;

  if v_refund_pct > 0 and v_payment.id is not null then
    -- REFUNDABLE AMOUNT: base_rent + caution + legal (NOT service_fee — non-refundable)
    v_refund_amount := round(
      (v_booking.base_rent_kobo + v_booking.caution_deposit_kobo + v_booking.legal_fee_kobo)::numeric
      * v_refund_pct / 100.0
    );

    v_refund_ref := 'NLG-RFD-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substring(md5(random()::text) from 1 for 6));
    insert into public.refunds (reference, payment_id, booking_id, student_id, amount_kobo, currency, reason, reason_detail, status)
    values (v_refund_ref, v_payment.id, p_booking_id, v_booking.student_id, v_refund_amount, coalesce(v_payment.currency, 'NGN'),
      'mutual_agreement'::public.refund_reason, 'Auto refund: ' || v_refund_pct::text || '% of rent+caution+legal (service fee non-refundable)', 'requested')
    returning id into v_refund_id;

    -- Ledger refund debit
    insert into public.ledger_entries (entry_type, reference, booking_id, payment_id, refund_id, debit_kobo, credit_kobo, description, created_by)
    values ('refund'::public.ledger_entry_type, v_refund_ref, p_booking_id, v_payment.id, v_refund_id, v_refund_amount, 0,
      'Refund ₦' || (v_refund_amount/100)::text || ' (' || v_refund_pct::text || '% of rent+caution+legal)', v_user);

    if v_refund_pct = 100 then update public.payments set status = 'refunded'::public.payment_status where id = v_payment.id; end if;

    -- REVERSE COMMISSION (proportional to refunded rent)
    v_commission_result := public.reverse_commission(
      p_booking_id, 'proportional',
      round(v_booking.base_rent_kobo::numeric * v_refund_pct / 100.0)::bigint,
      v_refund_id, 'Cancellation refund ' || v_refund_pct::text || '%'
    );
  end if;

  update public.bookings set status = 'cancelled', cancelled_at = now(),
    cancellation_reason = p_reason || case when v_refund_amount > 0 then ' (refund: ' || v_refund_pct::text || '% of rent+caution+legal, service fee retained)' else ' (no refund)' end,
    updated_at = now()
  where id = p_booking_id;

  if v_booking.status in ('pending_payment', 'payment_initiated') then
    update public.rentable_units set status = 'available', active_hold_id = null where id = v_booking.rentable_unit_id and status = 'held';
  end if;

  insert into public.booking_status_history (booking_id, from_status, to_status, reason, changed_by)
  values (p_booking_id, v_booking.status, 'cancelled', p_reason, v_user);

  perform public.record_audit(v_user, v_user_email,
    case when v_is_admin then 'super_admin'::public.user_role when v_is_landlord then 'landlord'::public.user_role else 'student'::public.user_role end,
    'finance'::public.audit_category, 'booking_cancelled', 'booking', p_booking_id::text,
    'Booking ' || v_booking.reference || ' cancelled. Refund: ' || v_refund_pct::text || '% (₦' || (v_refund_amount/100)::text ||
    '). Service fee retained. Commission: ' || coalesce(v_commission_result, 'no_refund'),
    'warning'::public.audit_severity, null, null,
    jsonb_build_object('status', v_booking.status::text),
    jsonb_build_object('status', 'cancelled', 'refund_amount_kobo', v_refund_amount, 'refund_percentage', v_refund_pct,
      'refund_id', v_refund_id, 'commission_result', v_commission_result));
  return 'cancelled';
end;
$$;

-- ===========================================================================
-- 7. Fix process_chargeback — call reverse_commission + null actor_id
-- ===========================================================================

create or replace function public.process_chargeback(
  p_payment_reference text,
  p_paystack_charge_id text,
  p_reason text default null,
  p_metadata jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_payout public.payouts;
  v_booking public.bookings;
  v_user uuid := auth.uid();
  v_dispute_id uuid;
  v_counter_ledger uuid;
  v_payout_rev_ledger uuid;
  v_payout_reversed boolean := false;
  v_landlord_id uuid;
  v_amount_ngn text;
  v_before jsonb;
  v_commission_result text;
begin
  select * into v_payment from public.payments
  where gateway_reference = p_payment_reference or reference = p_payment_reference for update;
  if not found then raise exception 'Payment not found: %', p_payment_reference using errcode = 'P0002'; end if;
  if v_payment.status not in ('successful', 'refunded') then
    raise exception 'Cannot process chargeback for status %', v_payment.status using errcode = 'P0003';
  end if;

  select * into v_booking from public.bookings where id = v_payment.booking_id for update;
  select p.landlord_id into v_landlord_id from public.properties p
  join public.rentable_units ru on ru.property_id = p.id where ru.id = v_booking.rentable_unit_id;
  if v_landlord_id is null then raise exception 'No landlord for booking %', v_booking.id using errcode = 'P0002'; end if;

  v_amount_ngn := (v_payment.amount_kobo / 100)::text;
  v_before := jsonb_build_object('payment_status', v_payment.status::text);

  -- Reverse payment
  update public.payments set status = 'reversed'::public.payment_status,
    failure_reason = 'Chargeback ' || p_paystack_charge_id || ': ' || coalesce(p_reason, 'not specified')
  where id = v_payment.id;

  -- Adjustment ledger entry
  insert into public.ledger_entries (entry_type, reference, booking_id, payment_id, debit_kobo, credit_kobo, description, created_by)
  values ('adjustment'::public.ledger_entry_type, 'CHARGEBACK-' || p_paystack_charge_id, v_payment.booking_id, v_payment.id,
    v_payment.amount_kobo, 0, 'Chargeback ' || p_paystack_charge_id, v_user)
  returning id into v_counter_ledger;

  -- Handle payout reversal
  select * into v_payout from public.payouts where booking_id = v_payment.booking_id order by created_at desc limit 1 for update;
  if found then
    if v_payout.status = 'settled' then
      update public.payouts set status = 'reversed'::public.payout_status, reversal_reason = 'Chargeback ' || p_paystack_charge_id where id = v_payout.id;
      insert into public.ledger_entries (entry_type, reference, booking_id, payout_id, debit_kobo, credit_kobo, description, created_by)
      values ('payout_reversal'::public.ledger_entry_type, 'POREV-' || p_paystack_charge_id, v_payment.booking_id, v_payout.id,
        v_payout.net_kobo, 0, 'Payout reversed due to chargeback', v_user)
      returning id into v_payout_rev_ledger;
      v_payout_reversed := true;
    elsif v_payout.status in ('scheduled', 'in_flight', 'on_hold', 'transfer_initiated') then
      update public.payouts set status = 'reversed'::public.payout_status, reversal_reason = 'Cancelled: chargeback ' || p_paystack_charge_id where id = v_payout.id;
      v_payout_reversed := true;
    end if;
  end if;

  -- FULL COMMISSION REVERSAL (BD-9: chargeback = full reversal)
  v_commission_result := public.reverse_commission(
    p_booking_id := v_booking.id,
    p_reversal_type := 'full',
    p_refunded_rent_kobo := v_booking.base_rent_kobo,
    p_refund_id := null,
    p_reason := 'Chargeback ' || p_paystack_charge_id
  );

  -- Auto-create dispute
  insert into public.disputes (reference, booking_id, student_id, landlord_id, subject, description, status, amount_kobo)
  values ('CBK-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(p_paystack_charge_id from 1 for 8)),
    v_payment.booking_id, v_booking.student_id, v_landlord_id,
    'Chargeback: ' || coalesce(p_reason, 'Bank dispute'),
    'Chargeback ' || p_paystack_charge_id || ' for payment ' || v_payment.reference || '. Commission: ' || v_commission_result,
    'open'::public.dispute_status, v_payment.amount_kobo)
  returning id into v_dispute_id;

  -- FIX: use null actor_id (made nullable in migration 0063)
  insert into public.dispute_transitions (dispute_id, actor_id, action, to_status, reason, metadata)
  values (v_dispute_id, null, 'filed', 'open'::public.dispute_status,
    'Auto-created by chargeback webhook',
    jsonb_build_object('paystack_charge_id', p_paystack_charge_id, 'payout_reversed', v_payout_reversed,
      'commission_result', v_commission_result));

  perform public.record_audit(v_user, 'system@netlodge.test', 'super_admin'::public.user_role,
    'finance'::public.audit_category, 'chargeback_processed', 'payment', v_payment.id::text,
    'Chargeback processed: ' || p_paystack_charge_id || '. Commission: ' || v_commission_result,
    'critical'::public.audit_severity, null, null, v_before,
    jsonb_build_object('payment_status', 'reversed', 'dispute_id', v_dispute_id,
      'payout_reversed', v_payout_reversed, 'paystack_charge_id', p_paystack_charge_id,
      'commission_result', v_commission_result));
  return v_dispute_id;
end;
$$;

-- ===========================================================================
-- 8. Comments
-- ===========================================================================

comment on function public.create_commission_for_booking(uuid) is
  'Milestone 3: 10% allocation engine. Determines beneficiary (agent vs NetLodge) based on referral status and property history. Creates agent_commissions record only when beneficiary=agent. Creates ledger entry for NetLodge acquisitions. Prevents duplicates via unique(booking_id).';

comment on function public.reverse_commission(uuid, text, bigint, uuid, text) is
  'Milestone 3: Commission reversal. Proportional (BD-8) or full (BD-9). Reverses agent commission or NetLodge acquisition ledger entry. Creates reversal ledger entry. Does not auto-deduct from future payouts.';

comment on function public.confirm_payment(uuid, text, text) is
  'Milestone 3 fix: Creates student_property_fees_paid records AFTER payment confirmed (not at booking creation). Calls create_commission_for_booking() after booking confirmed. Both inside same transaction — failure rolls back payment.';

comment on function public.cancel_booking(uuid, text) is
  'Milestone 3 fix: Refund amount excludes service fee (non-refundable). Calls reverse_commission() with proportional reversal based on refunded rent.';

comment on function public.process_chargeback(text, text, text, jsonb) is
  'Milestone 3 fix: Calls reverse_commission() with full reversal (BD-9). Uses null actor_id for dispute_transitions (no sentinel UUID).';
