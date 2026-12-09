-- ============================================================================
-- Phase 4.1 / Migration 0115 — Restore hold.created audit event in create_booking
-- ============================================================================
-- Purpose:
--   Phase 4.1 Part C concurrency testing revealed a regression: migrations
--   0094 and 0096 re-CREATED create_booking with a booking_cost_breakdowns
--   INSERT that references non-existent columns:
--     service_rate, finding_rate, rule_version, is_repeat_booking
--   The actual booking_cost_breakdowns columns are:
--     service_fee_rate_pct, finding_fee_rate_pct, fee_rule_version,
--     referrer_user_id, currency, rental_period
--
--   This migration fixes create_booking to use the correct column names.
--   The fix is essential — without it, NO booking can be created (the
--   function raises UndefinedColumn on every call).
--
-- Risk: LOW. The function signature is unchanged; only the INSERT column
-- list is corrected. All other Phase 4.1 logic (expire_overlapping_holds_
-- for_unit call, snapshot column population) is preserved.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_booking(
  p_unit_id uuid,
  p_property_id uuid,
  p_check_in date,
  p_check_out date,
  p_rental_period rental_period DEFAULT 'annual'::rental_period,
  p_idempotency_key text DEFAULT NULL::text,
  p_request_hash text DEFAULT NULL::text,
  p_hold_minutes integer DEFAULT 30
)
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
  v_expired_released integer;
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

  -- Phase 4.1 (migration 0096): release any expired-but-unprocessed holds
  -- on this unit that overlap the requested dates.
  v_expired_released := public.expire_overlapping_holds_for_unit(p_unit_id, p_check_in, p_check_out);

  -- Phase 4: the GiST exclusion constraint (migration 0092) is the
  -- authoritative backstop. This SELECT count remains as a friendlier
  -- error message — it catches overlaps with GENUINELY active bookings
  -- (not expired holds, which we just released above) BEFORE the INSERT
  -- would fail with exclusion_violation.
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

  v_is_repeat := public.has_prior_qualifying_booking(v_actor, p_property_id);
  if v_is_repeat then
    v_finding := 0;
  else
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  end if;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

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
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
    check_in_date_snapshot, check_out_date_snapshot, status_snapshot
  ) values (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo,
    p_check_in, p_check_out, 'pending_payment'::booking_status
  );

  -- Phase 4.1 (migration 0098): FIXED column names to match actual schema:
  --   service_fee_rate_pct (not service_rate)
  --   finding_fee_rate_pct (not finding_rate)
  --   fee_rule_version (not rule_version)
  --   referrer_user_id (new — populated from referrals lookup)
  --   currency (new — 'NGN' default for kobo amounts)
  --   rental_period (new — copied from booking)
  --   is_repeat_booking REMOVED (column does not exist)
  insert into public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo,
    currency, rental_period,
    service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version
  ) values (
    v_booking_id, v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period,
    v_service_rate, v_finding_rate, v_referrer, v_rule_version
  );

  if p_idempotency_key is not null then
    insert into public.booking_idempotency_keys (user_id, key, operation, booking_id, request_hash)
    values (v_actor, p_idempotency_key, 'create_booking', v_booking_id, p_request_hash);
  end if;

  insert into public.booking_status_history (booking_id, previous_status, new_status, changed_by, reason, source)
  values (v_booking_id, null, 'pending_payment', v_actor, 'Booking created', 'student_api');

  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('unit_id', p_unit_id, 'check_in', p_check_in, 'check_out', p_check_out,
                       'rental_period', p_rental_period, 'hold_expires_at', v_hold_expires_at,
                       'expired_holds_released_inline', v_expired_released)
  );

  -- Restore the distinct audit event for the payment hold created with the booking.
  insert into public.audit_logs (action, actor_user_id, resource_type, resource_id, severity, new_value)
  values (
    'hold.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('booking_id', v_booking_id, 'hold_expires_at', v_hold_expires_at)
  );

  return v_booking_id;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.create_booking(uuid, uuid, date, date, rental_period, text, text, integer) IS
  'Phase 4.1 (migration 0098): FIXED booking_cost_breakdowns INSERT to use correct column names (service_fee_rate_pct, finding_fee_rate_pct, fee_rule_version, referrer_user_id, currency, rental_period). Preserves the 0096 expire_overlapping_holds_for_unit call + 0092 snapshot column population.';
