-- ===========================================================================
-- NetLodge — Migration 0049: Phase 8.4 — finding fee waived at SOURCE
-- ===========================================================================
-- Corrects the finding-fee waiver to be applied at booking CREATION time,
-- not at allocation time. The cost snapshot excludes the finding fee for
-- same-property repeat bookings. No account 9000 adjustment is needed.
-- ===========================================================================
-- PHASE 10 REPAIR (2026-11-26): The four CREATE FUNCTION statements in this
-- file originally used `AS $function$ ... $function$` WITHOUT a trailing
-- semicolon after the closing $function$ tag. PostgreSQL 17 rejects this
-- ("syntax error at or near grant") because the parser treats the next
-- statement as a continuation of the CREATE FUNCTION. The missing semicolons
-- have been added after each $function$ close. Function bodies are unchanged.
-- Existing TEST/PROD environments that applied the original defective file
-- via a lenient tool are protected by migration 0113 (CREATE OR REPLACE).
-- ===========================================================================

-- Helper function
CREATE OR REPLACE FUNCTION public.has_prior_qualifying_booking(p_student_id uuid, p_property_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
  select exists (
    select 1
    from public.bookings b
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  ) or exists (
    select 1
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = p_student_id
      and b.property_id = p_property_id
      and b.status in ('pending_payment', 'payment_processing')
  );
$function$;


grant execute on function public.has_prior_qualifying_booking(uuid, uuid) to authenticated;
revoke execute on function public.has_prior_qualifying_booking(uuid, uuid) from anon, public;
grant execute on function public.has_prior_qualifying_booking(uuid, uuid) to service_role;

-- get_booking_pricing
CREATE OR REPLACE FUNCTION public.get_booking_pricing(p_unit_id uuid, p_check_in date DEFAULT NULL::date, p_check_out date DEFAULT NULL::date, p_rental_period rental_period DEFAULT 'annual'::rental_period, p_student_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(rent_kobo bigint, service_fee_kobo bigint, finding_fee_kobo bigint, legal_fee_kobo bigint, caution_fee_kobo bigint, total_kobo bigint, currency text, rental_period rental_period, service_fee_rate_pct numeric, finding_fee_rate_pct numeric, referrer_user_id uuid, fee_rule_version text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_unit          public.units;
  v_rent          bigint;
  v_service       bigint;
  v_finding       bigint;
  v_legal         bigint;
  v_caution       bigint;
  v_total         bigint;
  v_referrer      uuid;
  v_service_rate  numeric := 0.0550;
  v_finding_rate  numeric := 0.1000;
  v_rule_version  text := '2026.01';
  v_is_repeat     boolean := false;
begin
  select * into v_unit from public.units where id = p_unit_id;
  if not found then
    raise exception 'unit not found';
  end if;

  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;

  -- §3: Check same-property repeat — if yes, finding fee = 0.
  if p_student_id is not null then
    v_is_repeat := public.has_prior_qualifying_booking(p_student_id, v_unit.property_id);
  end if;

  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility (only for initial bookings).
  if not v_is_repeat and p_student_id is not null then
    select referrer_user_id into v_referrer
    from public.referrals
    where referred_user_id = p_student_id
      and status = 'qualified'
    order by attributed_at desc
    limit 1;
  end if;

  return query select
    v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN'::text, p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version;
end;
$function$;


grant execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) to authenticated;
revoke execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) from anon, public;
grant execute on function public.get_booking_pricing(uuid, date, date, public.rental_period, uuid) to service_role;

-- create_booking
CREATE OR REPLACE FUNCTION public.create_booking(p_unit_id uuid, p_property_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period DEFAULT 'annual'::rental_period, p_idempotency_key text DEFAULT NULL::text, p_request_hash text DEFAULT NULL::text, p_hold_minutes integer DEFAULT 30)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_actor           uuid;
  v_unit            public.units;
  v_property        public.properties;
  v_booking_id      uuid;
  v_reference       text;
  v_existing_id     uuid;
  v_existing_hash   text;
  v_overlap_count   bigint;
  v_rent            bigint;
  v_service         bigint;
  v_finding         bigint;
  v_legal           bigint;
  v_caution         bigint;
  v_total           bigint;
  v_referrer        uuid;
  v_service_rate    numeric := 0.0550;
  v_finding_rate    numeric := 0.1000;
  v_rule_version    text := '2026.01';
  v_hold_expires_at timestamptz;
  v_next_ref_seq    bigint;
  v_is_repeat       boolean := false;
begin
  v_actor := public.self_profile_id();
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if not public.is_account_active(v_actor) then raise exception 'Account not active'; end if;
  if not public.has_permission(v_actor, 'student.bookings.create') then
    raise exception 'Missing permission: student.bookings.create';
  end if;

  if p_idempotency_key is not null then
    select booking_id, request_hash into v_existing_id, v_existing_hash
    from public.booking_idempotency_keys
    where user_id = v_actor and key = p_idempotency_key and operation = 'create_booking'
    for share;
    if v_existing_id is not null then
      if v_existing_hash = p_request_hash then return v_existing_id; end if;
      raise exception 'Idempotency key conflict';
    end if;
  end if;

  if p_check_in >= p_check_out then raise exception 'check_in_date must be before check_out_date'; end if;
  if p_check_in < current_date then raise exception 'check_in_date cannot be in the past'; end if;

  select * into v_property from public.properties where id = p_property_id;
  if not found then raise exception 'Property not found'; end if;
  if v_property.status <> 'published' then raise exception 'Property is not published'; end if;

  select * into v_unit from public.units where id = p_unit_id for update;
  if not found then raise exception 'Unit not found'; end if;
  if v_unit.property_id <> p_property_id then raise exception 'Unit does not belong to the specified property'; end if;
  if v_unit.status not in ('available', 'held') then raise exception 'Unit is not bookable (status: %)', v_unit.status; end if;

  select count(*) into v_overlap_count
  from public.bookings b
  join public.booking_items bi on bi.booking_id = b.id
  where bi.unit_id = p_unit_id
    and b.status in ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
    and not (b.status = 'pending_payment' and b.hold_expires_at is not null and b.hold_expires_at <= now())
    and b.check_in_date < p_check_out
    and b.check_out_date > p_check_in;
  if v_overlap_count > 0 then raise exception 'Unit is not available for the requested dates'; end if;

  -- Cost calculation
  v_rent    := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_legal   := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;

  -- §3: Same-property repeat check — finding fee = 0 if repeat.
  v_is_repeat := public.has_prior_qualifying_booking(v_actor, p_property_id);
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  -- Referral eligibility (only for initial bookings).
  if not v_is_repeat then
    select referrer_user_id into v_referrer
    from public.referrals
    where referred_user_id = v_actor and status = 'qualified'
    order by attributed_at desc limit 1;
  end if;

  v_next_ref_seq := nextval('public.booking_reference_seq');
  v_reference := 'NL-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_ref_seq::text, 6, '0');
  v_hold_expires_at := now() + (p_hold_minutes || ' minutes')::interval;

  insert into public.bookings (
    reference, student_id, property_id, status,
    check_in_date, check_out_date, rental_period, hold_expires_at
  ) values (
    v_reference, v_actor, p_property_id, 'pending_payment',
    p_check_in, p_check_out, p_rental_period, v_hold_expires_at
  ) returning id into v_booking_id;

  insert into public.booking_items (
    booking_id, property_id, unit_id,
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot
  ) values (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo
  );

  insert into public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo, currency,
    rental_period, service_fee_rate_pct, finding_fee_rate_pct,
    referrer_user_id, fee_rule_version
  ) values (
    v_booking_id, v_rent, v_service, v_finding,
    v_legal, v_caution, v_total, 'NGN',
    p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version
  );

  insert into public.booking_status_history (
    booking_id, previous_status, new_status, changed_by, reason, source
  ) values (
    v_booking_id, null, 'pending_payment', v_actor, 'Booking created', 'student_api'
  );

  if p_idempotency_key is not null then
    insert into public.booking_idempotency_keys (key, user_id, operation, booking_id, request_hash)
    values (p_idempotency_key, v_actor, 'create_booking', v_booking_id, p_request_hash);
  end if;

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object(
      'reference', v_reference, 'unit_id', p_unit_id, 'property_id', p_property_id,
      'check_in', p_check_in, 'check_out', p_check_out, 'total_kobo', v_total,
      'is_same_property_repeat', v_is_repeat, 'finding_fee_kobo', v_finding
    )
  );
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'hold.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('hold_expires_at', v_hold_expires_at)
  );

  return v_booking_id;
end;
$function$;


grant execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) to authenticated;
revoke execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) from anon, public;
grant execute on function public.create_booking(uuid, uuid, date, date, public.rental_period, text, text, integer) to service_role;

-- allocate_booking_finances
CREATE OR REPLACE FUNCTION public.allocate_booking_finances(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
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
  if v_existing_alloc is not null then return v_existing_alloc; end if;

  if v_booking.status not in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed') then
    raise exception 'Booking is not confirmed (status: %)', v_booking.status;
  end if;

  select * into v_cost from public.booking_cost_breakdowns where booking_id = p_booking_id;
  if not found then raise exception 'Cost snapshot not found'; end if;

  select * into v_payment
  from public.payment_attempts
  where booking_id = p_booking_id and status = 'success'
  order by provider_verified_at desc limit 1;
  if not found then raise exception 'No successful payment found'; end if;

  if v_payment.amount_kobo <> v_cost.total_kobo then
    raise exception 'Payment amount (%) does not match cost snapshot (%)', v_payment.amount_kobo, v_cost.total_kobo;
  end if;

  if v_payment.reconciliation_status not in ('ok', 'late_payment') then
    raise exception 'Payment has reconciliation exception: %', v_payment.reconciliation_status;
  end if;

  -- The cost snapshot already has the correct finding_fee_kobo (0 for repeats,
  -- set at booking creation time by create_booking). We just need to determine
  -- WHERE the finding fee goes (if non-zero).
  v_finding_fee_kobo := v_cost.finding_fee_kobo;

  if v_finding_fee_kobo = 0 then
    -- Same-property repeat: fee already waived at source. No finding-fee
    -- ledger entry. No account 9000 adjustment. The ledger naturally
    -- balances because total_kobo excludes the finding fee.
    v_is_same_property_repeat := true;
    v_attribution_reason := 'same_property_repeat_finding_fee_waived';
    v_referrer := null; v_attributed := false;
  else
    -- Finding fee is non-zero. Determine if this is initial or different-property.
    select count(*) into v_prev_any_property_count
    from public.bookings b
    join public.booking_financial_allocations a on a.booking_id = b.id
    where b.student_id = v_booking.student_id
      and b.id <> p_booking_id
      and b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed');

    if v_prev_any_property_count > 0 then
      -- Different-property: fee to NetLodge, NOT referrer.
      v_is_different_property := true;
      v_finding_fee_account := '2100';
      v_finding_fee_entry_type := 'finding_fee_attribution';
      v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (different property)';
      v_attribution_reason := 'different_property_finding_fee_to_netlodge';
      v_referrer := null; v_attributed := false;
    else
      -- Initial booking: referrer or NetLodge.
      v_is_initial_booking := true;
      if v_cost.referrer_user_id is not null then
        select id into v_referral_id from public.referrals
        where referred_user_id = v_booking.student_id
          and referrer_user_id = v_cost.referrer_user_id and status = 'qualified'
        order by attributed_at desc limit 1;
        if v_referral_id is not null and v_cost.referrer_user_id <> v_booking.student_id then
          v_referrer := v_cost.referrer_user_id; v_attributed := true;
          v_finding_fee_account := '4000'; v_finding_fee_entry_type := 'referrer_payable';
          v_finding_fee_description := 'Finding fee (10%) attributed to referrer';
          v_attribution_reason := 'initial_booking_referrer_reward';
        else
          v_referrer := null; v_attributed := false;
          v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
          if v_cost.referrer_user_id = v_booking.student_id then
            v_finding_fee_description := 'Finding fee (10%) NetLodge (self-referral blocked)';
            v_attribution_reason := 'self_referral_blocked';
          else
            v_finding_fee_description := 'Finding fee (10%) NetLodge (referral no longer qualified)';
            v_attribution_reason := 'referral_no_longer_qualified';
          end if;
        end if;
      else
        v_referrer := null; v_attributed := false;
        v_finding_fee_account := '2100'; v_finding_fee_entry_type := 'finding_fee_attribution';
        v_finding_fee_description := 'Finding fee (10%) NetLodge revenue (no referrer)';
        v_attribution_reason := 'initial_booking_no_referrer_netlodge';
      end if;
    end if;
  end if;

  -- Ledger entries
  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, debit_kobo, description, actor_user_id, idempotency_key)
  values (v_transaction_id, 'payment_received', 'booking', p_booking_id, p_booking_id, v_payment.id, '1000', v_cost.total_kobo, 'Payment received for booking', v_actor, 'alloc-' || p_booking_id::text);

  insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
  values (v_transaction_id, 'landlord_payable', 'booking', p_booking_id, p_booking_id, v_payment.id, '3000', v_cost.rent_kobo, 'Rent payable to landlord', v_actor);

  if v_cost.service_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'service_fee_revenue', 'booking', p_booking_id, p_booking_id, v_payment.id, '2000', v_cost.service_fee_kobo, 'Service fee (5.5%) revenue', v_actor);
  end if;

  -- Finding fee: ONLY if non-zero (same-property repeats have 0 at source).
  -- NO account 9000 adjustment. The ledger balances naturally.
  if v_finding_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, v_finding_fee_entry_type, 'booking', p_booking_id, p_booking_id, v_payment.id, v_finding_fee_account, v_finding_fee_kobo, v_finding_fee_description, v_actor);
  end if;

  if v_cost.legal_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'legal_fee_allocation', 'booking', p_booking_id, p_booking_id, v_payment.id, '3100', v_cost.legal_fee_kobo, 'Legal fee payable to landlord', v_actor);
  end if;

  if v_cost.caution_fee_kobo > 0 then
    insert into public.financial_ledger_entries (transaction_id, entry_type, source_type, source_id, booking_id, payment_attempt_id, account_code, credit_kobo, description, actor_user_id)
    values (v_transaction_id, 'caution_fee_liability', 'booking', p_booking_id, p_booking_id, v_payment.id, '3200', v_cost.caution_fee_kobo, 'Caution fee liability', v_actor);
  end if;

  -- Verify balance
  select count(*) into v_overlap_count from (select sum(debit_kobo) d, sum(credit_kobo) c from public.financial_ledger_entries where transaction_id = v_transaction_id) s where s.d <> s.c;
  if v_overlap_count > 0 then raise exception 'Ledger imbalance'; end if;

  -- Allocation summary
  insert into public.booking_financial_allocations (booking_id, payment_attempt_id, transaction_id, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, referrer_user_id, referrer_attributed, allocation_snapshot)
  values (p_booking_id, v_payment.id, v_transaction_id, v_cost.rent_kobo, v_cost.service_fee_kobo, v_cost.finding_fee_kobo, v_cost.legal_fee_kobo, v_cost.caution_fee_kobo, v_cost.total_kobo, v_referrer, v_attributed,
    jsonb_build_object('cost_snapshot', row_to_json(v_cost), 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'is_different_property', v_is_different_property, 'is_initial_booking', v_is_initial_booking, 'finding_fee_waived', v_is_same_property_repeat, 'fee_rule_version', v_cost.fee_rule_version));

  insert into public.referral_attribution_snapshots (booking_id, referrer_user_id, referral_id, attributed, attribution_reason)
  values (p_booking_id, v_referrer, v_referral_id, v_attributed, v_attribution_reason);

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values ('finance.allocated', v_actor, 'booking', p_booking_id, 'info', jsonb_build_object('transaction_id', v_transaction_id, 'total_kobo', v_cost.total_kobo, 'attribution_reason', v_attribution_reason, 'is_same_property_repeat', v_is_same_property_repeat, 'finding_fee_waived', v_is_same_property_repeat));

  insert into public.notification_outbox (event_type, resource_type, resource_id, recipient_id, payload)
  values ('finance.allocated', 'booking', p_booking_id, v_booking.student_id, jsonb_build_object('title', 'Payment confirmed and funds allocated', 'message', 'Your booking has been confirmed.', 'booking_id', p_booking_id, 'transaction_id', v_transaction_id, 'total_kobo', v_cost.total_kobo, 'finding_fee_waived', v_is_same_property_repeat));

  return v_transaction_id;
end;
$function$;


grant execute on function public.allocate_booking_finances(uuid) to service_role;
revoke execute on function public.allocate_booking_finances(uuid) from anon, public, authenticated;
