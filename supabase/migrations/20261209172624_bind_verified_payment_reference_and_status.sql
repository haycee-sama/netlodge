-- Bind provider verification to the exact payment attempt before confirmation.
BEGIN;
CREATE OR REPLACE FUNCTION public.process_verified_payment(p_attempt_id uuid, p_provider_data jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_cost public.booking_cost_breakdowns;
  v_provider_amt bigint;
  v_provider_cur text;
  v_provider_ref text;
  v_provider_status text;
  v_overlap_count bigint;
  v_item public.booking_items;
  v_recon public.reconciliation_status := 'ok';
  v_recon_notes text;
  v_late boolean := false;
BEGIN
  IF p_attempt_id IS NULL OR p_provider_data IS NULL OR jsonb_typeof(p_provider_data) <> 'object' THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid verified payment input';
  END IF;

  SELECT * INTO v_attempt FROM public.payment_attempts WHERE id=p_attempt_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found'; END IF;

  IF v_attempt.status='success' THEN
    RETURN v_attempt.booking_id;
  END IF;

  BEGIN
    v_provider_amt := (p_provider_data->>'amount')::bigint;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider amount is invalid';
  END;
  v_provider_cur := upper(p_provider_data->>'currency');
  v_provider_ref := p_provider_data->>'reference';
  v_provider_status := lower(p_provider_data->>'status');

  -- The trusted RPC independently binds the verified provider response to
  -- the exact attempt; a valid HMAC alone is not sufficient.
  IF v_provider_ref IS NULL OR v_provider_ref IS DISTINCT FROM v_attempt.reference THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider reference does not match payment attempt';
  END IF;
  IF v_provider_status IS DISTINCT FROM 'success' THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider transaction is not successful';
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id=v_attempt.booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;

  SELECT * INTO v_cost FROM public.booking_cost_breakdowns WHERE booking_id=v_attempt.booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cost snapshot not found'; END IF;

  IF v_attempt.amount_kobo <> v_cost.total_kobo THEN
    v_recon := 'amount_mismatch';
    v_recon_notes := 'Stored payment attempt amount does not match immutable booking cost snapshot';
  END IF;
  IF v_provider_amt <> v_cost.total_kobo THEN
    v_recon := 'amount_mismatch';
    v_recon_notes := coalesce(v_recon_notes || '; ','') ||
      'Expected ' || v_cost.total_kobo || ' kobo, got ' || coalesce(v_provider_amt::text,'NULL') || ' kobo';
  END IF;

  IF v_provider_cur IS DISTINCT FROM upper(v_attempt.currency) THEN
    v_recon := 'currency_mismatch';
    v_recon_notes := coalesce(v_recon_notes || '; ','') ||
      'Expected ' || v_attempt.currency || ', got ' || coalesce(v_provider_cur,'NULL');
  END IF;

  IF v_recon <> 'ok' THEN
    UPDATE public.payment_attempts
    SET status='success', provider_response=p_provider_data,
        provider_verified_at=now(), reconciliation_status=v_recon,
        reconciliation_notes=v_recon_notes, updated_at=now()
    WHERE id=p_attempt_id;
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('payment.mismatch',NULL,'payment_attempt',p_attempt_id,'critical',
      jsonb_build_object('reconciliation_status',v_recon,'notes',v_recon_notes));
    RETURN v_attempt.booking_id;
  END IF;

  IF v_booking.status IN ('cancelled','expired','checked_out','completed') THEN
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Booking already in terminal status: ' || v_booking.status;
  ELSIF v_booking.hold_expires_at IS NOT NULL AND v_booking.hold_expires_at <= now() THEN
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Payment received after hold expired';
  END IF;

  SELECT * INTO v_item FROM public.booking_items WHERE booking_id=v_attempt.booking_id;
  IF v_item.id IS NULL THEN RAISE EXCEPTION 'Booking item not found'; END IF;

  SELECT count(*) INTO v_overlap_count
  FROM public.bookings b
  JOIN public.booking_items bi ON bi.booking_id=b.id
  WHERE bi.unit_id=v_item.unit_id
    AND b.id<>v_attempt.booking_id
    AND b.status IN ('confirmed','checked_in','occupied')
    AND b.check_in_date<v_booking.check_out_date
    AND b.check_out_date>v_booking.check_in_date;

  IF v_overlap_count>0 THEN
    v_late := true;
    v_recon := 'unit_unavailable';
    v_recon_notes := coalesce(v_recon_notes || '; ','') || 'Unit already booked by another confirmed booking';
  END IF;

  UPDATE public.payment_attempts
  SET status='success', provider_response=p_provider_data,
      provider_verified_at=now(), reconciliation_status=v_recon,
      reconciliation_notes=v_recon_notes, updated_at=now()
  WHERE id=p_attempt_id;

  IF v_late THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('payment.late_success',NULL,'payment_attempt',p_attempt_id,'warning',
      jsonb_build_object('reconciliation_status',v_recon,'notes',v_recon_notes));
    RETURN v_attempt.booking_id;
  END IF;

  UPDATE public.bookings SET status='confirmed',hold_expires_at=NULL,updated_at=now()
  WHERE id=v_attempt.booking_id;

  INSERT INTO public.booking_status_history(booking_id,previous_status,new_status,changed_by,reason,source)
  VALUES(v_attempt.booking_id,v_booking.status,'confirmed',NULL,'Payment verified by provider','system');

  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
  VALUES('payment.success',NULL,'booking',v_attempt.booking_id,'info',
    jsonb_build_object('payment_attempt_id',p_attempt_id,'reference',v_provider_ref,'amount_kobo',v_provider_amt));

  RETURN v_attempt.booking_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.process_verified_payment(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_verified_payment(uuid,jsonb) TO service_role;
DO $assert$
BEGIN
  IF pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure) NOT ILIKE '%v_provider_ref IS DISTINCT FROM v_attempt.reference%' THEN
    RAISE EXCEPTION 'Payment RPC reference binding missing';
  END IF;
  IF pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure) NOT ILIKE '%v_provider_status IS DISTINCT FROM ''success''%' THEN
    RAISE EXCEPTION 'Payment RPC provider status validation missing';
  END IF;
  IF has_function_privilege('authenticated','public.process_verified_payment(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated must not execute process_verified_payment';
  END IF;
END
$assert$;
COMMIT;