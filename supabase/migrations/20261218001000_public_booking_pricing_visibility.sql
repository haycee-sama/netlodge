-- The public pricing endpoint uses a service-role RPC, so the RPC itself
-- must enforce the same publication/verification boundary as public listings.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_booking_pricing(
  p_unit_id uuid,
  p_check_in date DEFAULT NULL::date,
  p_check_out date DEFAULT NULL::date,
  p_rental_period public.rental_period DEFAULT 'annual'::public.rental_period,
  p_student_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  rent_kobo bigint,
  service_fee_kobo bigint,
  finding_fee_kobo bigint,
  legal_fee_kobo bigint,
  caution_fee_kobo bigint,
  total_kobo bigint,
  currency text,
  rental_period public.rental_period,
  service_fee_rate_pct numeric,
  finding_fee_rate_pct numeric,
  referrer_user_id uuid,
  fee_rule_version text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_rent bigint;
  v_service bigint;
  v_finding bigint;
  v_legal bigint;
  v_caution bigint;
  v_total bigint;
  v_service_rate numeric := 0.0550;
  v_finding_rate numeric := 0.1000;
  v_rule_version text := '2026.01';
  v_referrer uuid;
  v_is_repeat boolean := false;
BEGIN
  -- Match the public catalogue: only non-deleted units belonging to a
  -- published, approved property with a public slug can be priced by ID.
  -- Conceal all other units as "not found".
  SELECT u.rent_kobo, u.caution_fee_kobo, u.legal_fee_kobo
    INTO v_rent, v_caution, v_legal
  FROM public.units u
  JOIN public.properties p ON p.id = u.property_id
  WHERE u.id = p_unit_id
    AND u.deleted_at IS NULL
    AND p.slug IS NOT NULL
    AND p.status = 'published'
    AND p.verification_status = 'approved';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unit not found';
  END IF;

  IF p_check_in IS NULL THEN
    p_check_in := current_date;
  END IF;
  IF p_check_out IS NULL THEN
    p_check_out := CASE p_rental_period
      WHEN 'annual' THEN p_check_in + interval '365 days'
      WHEN 'biannual' THEN p_check_in + interval '183 days'
      WHEN 'quarterly' THEN p_check_in + interval '91 days'
      WHEN 'semester' THEN p_check_in + interval '152 days'
      WHEN 'monthly' THEN p_check_in + interval '30 days'
    END;
  END IF;
  IF p_check_out IS NULL OR p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'Invalid booking date range';
  END IF;

  IF p_student_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.bookings b
      JOIN public.booking_items bi ON bi.booking_id = b.id
      WHERE bi.unit_id = p_unit_id
        AND b.student_id = p_student_id
        AND b.status IN ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
    ) INTO v_is_repeat;
  END IF;

  v_service := round(v_rent * v_service_rate)::bigint;
  IF v_is_repeat THEN
    v_finding := 0;
  ELSE
    v_finding := round(v_rent * v_finding_rate)::bigint;
  END IF;

  v_total := v_rent + v_service + v_finding + v_legal + v_caution;

  IF NOT v_is_repeat AND p_student_id IS NOT NULL THEN
    SELECT r.referrer_user_id INTO v_referrer
    FROM public.referrals r
    WHERE r.referred_user_id = p_student_id
      AND r.status = 'qualified'
    ORDER BY r.attributed_at DESC
    LIMIT 1;
  END IF;

  RETURN QUERY SELECT
    v_rent, v_service, v_finding, v_legal, v_caution, v_total,
    'NGN', p_rental_period, v_service_rate, v_finding_rate,
    v_referrer, v_rule_version;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_booking_pricing(uuid, date, date, public.rental_period, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_booking_pricing(uuid, date, date, public.rental_period, uuid)
  TO service_role;

DO $assert$
DECLARE
  v_definition text := pg_get_functiondef(
    'public.get_booking_pricing(uuid,date,date,public.rental_period,uuid)'::regprocedure
  );
BEGIN
  IF position('p.status = ''published''' IN v_definition) = 0
     OR position('p.verification_status = ''approved''' IN v_definition) = 0
     OR position('p.slug IS NOT NULL' IN v_definition) = 0
     OR position('u.deleted_at IS NULL' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Public booking pricing must enforce published, approved, slugged property and live-unit scope';
  END IF;
  IF has_function_privilege('anon', 'public.get_booking_pricing(uuid,date,date,public.rental_period,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_booking_pricing(uuid,date,date,public.rental_period,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.get_booking_pricing(uuid,date,date,public.rental_period,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'get_booking_pricing must remain service-role-only';
  END IF;
END;
$assert$;

COMMIT;
