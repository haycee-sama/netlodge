-- Allow property-scoped Agent booking coordination for check-in/check-out only.
-- Existing landlord permission + ownership checks remain unchanged for owners.
BEGIN;

CREATE OR REPLACE FUNCTION public.landlord_check_in(p_booking_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_booking public.bookings;
  v_is_owner boolean;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;

  v_is_owner := public.owns_property(v_actor, v_booking.property_id);
  IF v_is_owner THEN
    IF NOT public.has_permission(v_actor, 'landlord.bookings.checkin') THEN
      RAISE EXCEPTION 'Missing permission: landlord.bookings.checkin';
    END IF;
  ELSIF NOT public.has_agent_assignment_permission(
    v_actor, v_booking.property_id, 'agent.bookings.coordinate_assigned'
  ) THEN
    RAISE EXCEPTION 'Not authorized for this booking';
  END IF;

  IF v_booking.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Booking cannot be checked in from status %', v_booking.status;
  END IF;

  UPDATE public.bookings
  SET status = 'checked_in', updated_at = now()
  WHERE id = p_booking_id;

  INSERT INTO public.booking_checkins (booking_id, checked_in_by)
  VALUES (p_booking_id, v_actor);

  INSERT INTO public.booking_status_history (
    booking_id, previous_status, new_status, changed_by, reason, source
  )
  VALUES (
    p_booking_id, v_booking.status, 'checked_in', v_actor,
    CASE WHEN v_is_owner THEN 'Landlord check-in' ELSE 'Agent check-in' END,
    'landlord_api'
  );

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('booking.checked_in', v_actor, 'booking', p_booking_id, 'info');

  RETURN p_booking_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.landlord_check_out(p_booking_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
  v_booking public.bookings;
  v_is_owner boolean;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;

  v_is_owner := public.owns_property(v_actor, v_booking.property_id);
  IF v_is_owner THEN
    IF NOT public.has_permission(v_actor, 'landlord.bookings.checkout') THEN
      RAISE EXCEPTION 'Missing permission: landlord.bookings.checkout';
    END IF;
  ELSIF NOT public.has_agent_assignment_permission(
    v_actor, v_booking.property_id, 'agent.bookings.coordinate_assigned'
  ) THEN
    RAISE EXCEPTION 'Not authorized for this booking';
  END IF;

  IF v_booking.status NOT IN ('checked_in', 'occupied') THEN
    RAISE EXCEPTION 'Booking cannot be checked out from status %', v_booking.status;
  END IF;

  UPDATE public.bookings
  SET status = 'checked_out', updated_at = now()
  WHERE id = p_booking_id;

  INSERT INTO public.booking_checkouts (booking_id, checked_out_by)
  VALUES (p_booking_id, v_actor);

  INSERT INTO public.booking_status_history (
    booking_id, previous_status, new_status, changed_by, reason, source
  )
  VALUES (
    p_booking_id, v_booking.status, 'checked_out', v_actor,
    CASE WHEN v_is_owner THEN 'Landlord check-out' ELSE 'Agent check-out' END,
    'landlord_api'
  );

  INSERT INTO public.audit_logs (action, actor_user_id, resource_type, resource_id, severity)
  VALUES ('booking.checked_out', v_actor, 'booking', p_booking_id, 'info');

  RETURN p_booking_id;
END;
$function$;

-- These RPCs already exist and are intentionally SECURITY DEFINER because
-- they perform the transactional booking state transition and audit inserts.
-- They are not granted to anon/public; authorization is explicit above.
REVOKE ALL ON FUNCTION public.landlord_check_in(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.landlord_check_out(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.landlord_check_in(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.landlord_check_out(uuid) TO authenticated;

DO $assert$
DECLARE
  v_checkin_def text;
  v_checkout_def text;
BEGIN
  SELECT pg_get_functiondef('public.landlord_check_in(uuid)'::regprocedure) INTO v_checkin_def;
  SELECT pg_get_functiondef('public.landlord_check_out(uuid)'::regprocedure) INTO v_checkout_def;

  IF position('agent.bookings.coordinate_assigned' in v_checkin_def) = 0
     OR position('agent.bookings.coordinate_assigned' in v_checkout_def) = 0
     OR position('owns_property' in v_checkin_def) = 0
     OR position('owns_property' in v_checkout_def) = 0 THEN
    RAISE EXCEPTION 'Booking check-in/out must authorize both owners and explicitly delegated Agents';
  END IF;
END;
$assert$;

COMMIT;