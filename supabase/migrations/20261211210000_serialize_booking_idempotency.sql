-- Serialize booking creation by actor + idempotency key before lookup.
-- This makes concurrent retries return the first committed booking instead of
-- surfacing a unique-key violation to the losing request.
BEGIN;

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
DECLARE
  v_actor uuid;
  v_unit public.units;
  v_property public.properties;
  v_booking_id uuid;
  v_reference text;
  v_existing_id uuid;
  v_existing_hash text;
  v_overlap_count bigint;
  v_expired_released integer;
  v_rent bigint;
  v_service bigint;
  v_finding bigint;
  v_legal bigint;
  v_caution bigint;
  v_total bigint;
  v_referrer uuid;
  v_service_rate numeric := 0.0550;
  v_finding_rate numeric := 0.1000;
  v_rule_version text := '2026.01';
  v_hold_expires_at timestamptz;
  v_hold_minutes integer;
  v_next_ref_seq bigint;
  v_is_repeat boolean := false;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor, 'student.bookings.create') THEN
    RAISE EXCEPTION 'Missing permission: student.bookings.create' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    IF btrim(p_idempotency_key) = '' OR length(p_idempotency_key) > 200 THEN
      RAISE EXCEPTION 'Invalid idempotency key';
    END IF;
    IF p_request_hash IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'A SHA-256 request hash is required when an idempotency key is supplied';
    END IF;

    -- The lock is transaction-scoped and keyed by actor, operation and key.
    -- Hash collisions only serialize unrelated requests; they cannot merge data.
    PERFORM pg_advisory_xact_lock(
      hashtextextended(v_actor::text || ':create_booking:' || p_idempotency_key, 0)
    );

    SELECT booking_id, request_hash INTO v_existing_id, v_existing_hash
    FROM public.booking_idempotency_keys
    WHERE user_id = v_actor
      AND key = p_idempotency_key
      AND operation = 'create_booking'
    FOR SHARE;
    IF v_existing_id IS NOT NULL THEN
      IF v_existing_hash = p_request_hash THEN RETURN v_existing_id; END IF;
      RAISE EXCEPTION 'Idempotency key conflict';
    END IF;
  END IF;

  IF p_check_in IS NULL OR p_check_out IS NULL OR p_check_in >= p_check_out THEN
    RAISE EXCEPTION 'check_in_date must be before check_out_date';
  END IF;
  IF p_check_in < current_date THEN RAISE EXCEPTION 'check_in_date cannot be in the past'; END IF;

  v_hold_minutes := COALESCE(
    (public.get_active_config_value('booking.hold_duration_minutes') #>> '{}')::integer,
    30
  );
  IF v_hold_minutes < 5 OR v_hold_minutes > 1440 THEN
    RAISE EXCEPTION 'Configured booking hold duration must be between 5 and 1440 minutes';
  END IF;

  SELECT * INTO v_property FROM public.properties WHERE id = p_property_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Property not found'; END IF;
  IF v_property.status <> 'published' THEN RAISE EXCEPTION 'Property is not published'; END IF;

  SELECT * INTO v_unit FROM public.units WHERE id = p_unit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unit not found'; END IF;
  IF v_unit.property_id <> p_property_id THEN RAISE EXCEPTION 'Unit does not belong to the specified property'; END IF;
  IF v_unit.status NOT IN ('available', 'held') THEN
    RAISE EXCEPTION 'Unit is not bookable (status: %)', v_unit.status;
  END IF;

  v_expired_released := public.expire_overlapping_holds_for_unit(p_unit_id, p_check_in, p_check_out);

  SELECT count(*) INTO v_overlap_count
  FROM public.bookings b
  JOIN public.booking_items bi ON bi.booking_id = b.id
  WHERE bi.unit_id = p_unit_id
    AND b.status IN ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
    AND NOT (b.status = 'pending_payment' AND b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= now())
    AND b.check_in_date < p_check_out
    AND b.check_out_date > p_check_in;
  IF v_overlap_count > 0 THEN
    RAISE EXCEPTION 'Unit is not available for the requested dates';
  END IF;

  v_rent := v_unit.rent_kobo;
  v_service := round(v_rent::numeric * v_service_rate)::bigint;
  v_legal := v_unit.legal_fee_kobo;
  v_caution := v_unit.caution_fee_kobo;

  v_is_repeat := public.has_prior_qualifying_booking(v_actor, p_property_id);
  IF v_is_repeat THEN
    v_finding := 0;
  ELSE
    v_finding := round(v_rent::numeric * v_finding_rate)::bigint;
  END IF;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  IF NOT v_is_repeat THEN
    SELECT referrer_user_id INTO v_referrer
    FROM public.referrals
    WHERE referred_user_id = v_actor AND status = 'qualified'
    ORDER BY attributed_at DESC
    LIMIT 1;
  END IF;

  v_next_ref_seq := nextval('public.booking_reference_seq');
  v_reference := 'NL-' || to_char(now(), 'YYYY') || '-' || lpad(v_next_ref_seq::text, 6, '0');
  v_hold_expires_at := now() + make_interval(mins => v_hold_minutes);

  INSERT INTO public.bookings (
    reference, student_id, property_id, status,
    check_in_date, check_out_date, rental_period, hold_expires_at
  ) VALUES (
    v_reference, v_actor, p_property_id, 'pending_payment',
    p_check_in, p_check_out, p_rental_period, v_hold_expires_at
  ) RETURNING id INTO v_booking_id;

  INSERT INTO public.booking_items (
    booking_id, property_id, unit_id,
    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
    check_in_date_snapshot, check_out_date_snapshot, status_snapshot
  ) VALUES (
    v_booking_id, p_property_id, p_unit_id,
    v_unit.name, v_unit.unit_type::text, v_unit.rent_kobo,
    p_check_in, p_check_out, 'pending_payment'::public.booking_status
  );

  INSERT INTO public.booking_cost_breakdowns (
    booking_id, rent_kobo, service_fee_kobo, finding_fee_kobo,
    legal_fee_kobo, caution_fee_kobo, total_kobo,
    currency, rental_period,
    service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version
  ) VALUES (
    v_booking_id, v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period,
    v_service_rate, v_finding_rate, v_referrer, v_rule_version
  );

  IF p_idempotency_key IS NOT NULL THEN
    INSERT INTO public.booking_idempotency_keys (user_id, key, operation, booking_id, request_hash)
    VALUES (v_actor, p_idempotency_key, 'create_booking', v_booking_id, p_request_hash);
  END IF;

  INSERT INTO public.booking_status_history (
    booking_id, previous_status, new_status, changed_by, reason, source
  ) VALUES (
    v_booking_id, NULL, 'pending_payment', v_actor, 'Booking created', 'student_api'
  );

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'booking.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object(
      'unit_id', p_unit_id, 'check_in', p_check_in, 'check_out', p_check_out,
      'rental_period', p_rental_period, 'hold_expires_at', v_hold_expires_at,
      'expired_holds_released_inline', v_expired_released,
      'hold_duration_minutes', v_hold_minutes
    )
  );

  INSERT INTO public.audit_logs (
    action, actor_user_id, resource_type, resource_id, severity, new_value
  ) VALUES (
    'hold.created', v_actor, 'booking', v_booking_id, 'info',
    jsonb_build_object('booking_id', v_booking_id, 'hold_expires_at', v_hold_expires_at)
  );

  RETURN v_booking_id;
END;
$function$;

COMMIT;
