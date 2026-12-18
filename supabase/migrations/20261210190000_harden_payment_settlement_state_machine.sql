-- Harden payment settlement against duplicate successful attempts and booking races.
-- TEST-only rollout: this migration is committed to the feature branch and is
-- applied to the connected TEST project only after CI validation.

BEGIN;

CREATE OR REPLACE FUNCTION public.process_verified_payment(
  p_attempt_id uuid,
  p_provider_data jsonb
) RETURNS uuid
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
  v_item public.booking_items;
  v_overlap_count bigint;
  v_recon public.reconciliation_status := 'ok';
  v_recon_notes text;
  v_late boolean := false;
BEGIN
  IF p_attempt_id IS NULL OR p_provider_data IS NULL
     OR jsonb_typeof(p_provider_data) <> 'object' THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid verified payment input';
  END IF;

  -- Lock the attempt, then its booking. All payment settlement paths use this
  -- order so a cancellation and a webhook serialize on the booking row.
  SELECT * INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found'; END IF;

  -- A repeated success for the same attempt is an idempotent no-op.
  IF v_attempt.status = 'success' THEN
    RETURN v_attempt.booking_id;
  END IF;

  -- A completed refund is terminal for this payment attempt. A delayed
  -- charge.success notification must never resurrect a refunded transaction.
  IF v_attempt.status = 'reversed' THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.reconciliation_exception',NULL,'payment_attempt',p_attempt_id,'critical',
      jsonb_build_object('event','charge_success_after_refund_processed','reference',v_attempt.reference));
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

  IF v_provider_ref IS NULL OR v_provider_ref IS DISTINCT FROM v_attempt.reference THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider reference does not match payment attempt';
  END IF;
  IF v_provider_status IS DISTINCT FROM 'success' THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider transaction is not successful';
  END IF;
  IF v_provider_amt IS NULL OR v_provider_amt <= 0 THEN
    RAISE EXCEPTION USING errcode='22023', message='Provider amount must be positive';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_attempt.booking_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found'; END IF;

  SELECT * INTO v_cost
  FROM public.booking_cost_breakdowns
  WHERE booking_id = v_attempt.booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cost snapshot not found'; END IF;

  -- Never accept a provider amount against a mutated or stale attempt amount.
  IF v_attempt.amount_kobo <> v_cost.total_kobo OR v_provider_amt <> v_attempt.amount_kobo THEN
    v_recon := 'amount_mismatch';
    v_recon_notes := format(
      'Attempt=%s kobo; snapshot=%s kobo; provider=%s kobo',
      v_attempt.amount_kobo, v_cost.total_kobo, v_provider_amt
    );
  ELSIF v_provider_cur IS DISTINCT FROM upper(v_attempt.currency)
        OR v_provider_cur IS DISTINCT FROM 'NGN' THEN
    v_recon := 'currency_mismatch';
    v_recon_notes := format(
      'Expected %s; provider returned %s',
      v_attempt.currency, coalesce(v_provider_cur, 'NULL')
    );
  END IF;

  IF v_recon <> 'ok' THEN
    UPDATE public.payment_attempts
    SET status = 'success',
        provider_response = p_provider_data,
        provider_verified_at = now(),
        reconciliation_status = v_recon,
        reconciliation_notes = v_recon_notes,
        updated_at = now()
    WHERE id = p_attempt_id;

    -- A captured payment with an amount/currency mismatch cannot satisfy this
    -- booking. Release its unpaid hold and block another checkout while
    -- finance reconciles the captured funds.
    IF v_booking.status IN ('pending_payment','payment_processing') THEN
      UPDATE public.bookings
      SET status='expired', hold_expires_at=NULL, updated_at=now()
      WHERE id=v_attempt.booking_id;
      INSERT INTO public.booking_status_history(
        booking_id, previous_status, new_status, changed_by, reason, source
      ) VALUES (
        v_attempt.booking_id, v_booking.status, 'expired', NULL,
        coalesce(v_recon_notes, 'Payment amount or currency did not match the booking'), 'system'
      );
    END IF;

    INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES ('payment.mismatch', NULL, 'payment_attempt', p_attempt_id, 'critical',
      jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    RETURN v_attempt.booking_id;
  END IF;

  -- A different successful attempt for this booking means this is a second
  -- captured charge. Record it as a duplicate success; never silently accept
  -- a second payment or confirm the booking twice.
  IF EXISTS (
    SELECT 1
    FROM public.payment_attempts sibling
    WHERE sibling.booking_id = v_attempt.booking_id
      AND sibling.id <> p_attempt_id
      AND sibling.status = 'success'
      AND sibling.provider_verified_at IS NOT NULL
  ) THEN
    UPDATE public.payment_attempts
    SET status = 'success',
        provider_response = p_provider_data,
        provider_verified_at = now(),
        reconciliation_status = 'duplicate_success',
        reconciliation_notes = 'Another provider-verified payment attempt already succeeded for this booking',
        updated_at = now()
    WHERE id = p_attempt_id;

    INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES ('payment.duplicate_success', NULL, 'payment_attempt', p_attempt_id, 'critical',
      jsonb_build_object('booking_id', v_attempt.booking_id, 'reference', v_provider_ref));
    RETURN v_attempt.booking_id;
  END IF;

  -- Only an unpaid, active hold can be confirmed. All other booking states
  -- represent late or out-of-band money and require reconciliation/refund.
  IF v_booking.status NOT IN ('pending_payment', 'payment_processing') THEN
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Booking is no longer payable; current status: ' || v_booking.status::text;
  ELSIF v_booking.hold_expires_at IS NOT NULL AND v_booking.hold_expires_at <= now() THEN
    v_late := true;
    v_recon := 'late_payment';
    v_recon_notes := 'Payment received after booking hold expired';
  END IF;

  SELECT * INTO v_item
  FROM public.booking_items
  WHERE booking_id = v_attempt.booking_id;
  IF v_item.id IS NULL THEN RAISE EXCEPTION 'Booking item not found'; END IF;

  SELECT count(*) INTO v_overlap_count
  FROM public.bookings b
  JOIN public.booking_items bi ON bi.booking_id = b.id
  WHERE bi.unit_id = v_item.unit_id
    AND b.id <> v_attempt.booking_id
    AND b.status IN ('confirmed', 'checked_in', 'occupied')
    AND b.check_in_date < v_booking.check_out_date
    AND b.check_out_date > v_booking.check_in_date;

  IF v_overlap_count > 0 THEN
    v_late := true;
    v_recon := 'unit_unavailable';
    v_recon_notes := coalesce(v_recon_notes || '; ', '') ||
      'Unit is already reserved by another confirmed booking';
  END IF;

  UPDATE public.payment_attempts
  SET status = 'success',
      provider_response = p_provider_data,
      provider_verified_at = now(),
      reconciliation_status = v_recon,
      reconciliation_notes = v_recon_notes,
      updated_at = now()
  WHERE id = p_attempt_id;

  IF v_late THEN
    -- Release an expired/unavailable pending hold so the Student UI cannot
    -- offer another checkout against a payment that already needs review.
    IF v_booking.status IN ('pending_payment', 'payment_processing')
       AND v_recon IN ('late_payment', 'unit_unavailable') THEN
      UPDATE public.bookings
      SET status='expired', hold_expires_at=NULL, updated_at=now()
      WHERE id=v_attempt.booking_id;

      INSERT INTO public.booking_status_history(
        booking_id, previous_status, new_status, changed_by, reason, source
      ) VALUES (
        v_attempt.booking_id, v_booking.status, 'expired', NULL,
        coalesce(v_recon_notes, 'Payment was received after the booking could no longer be honored'),
        'system'
      );
    END IF;

    INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES ('payment.late_success', NULL, 'payment_attempt', p_attempt_id, 'warning',
      jsonb_build_object('reconciliation_status', v_recon, 'notes', v_recon_notes));
    RETURN v_attempt.booking_id;
  END IF;

  -- The booking_items GiST exclusion constraint is the final concurrency
  -- guard. If another active reservation wins the race, keep the captured
  -- payment recorded but flag it for manual refund/reconciliation.
  BEGIN
    UPDATE public.bookings
    SET status = 'confirmed',
        hold_expires_at = NULL,
        updated_at = now()
    WHERE id = v_attempt.booking_id;

    INSERT INTO public.booking_status_history(
      booking_id, previous_status, new_status, changed_by, reason, source
    ) VALUES (
      v_attempt.booking_id, v_booking.status, 'confirmed', NULL,
      'Payment verified by provider', 'system'
    );
  EXCEPTION WHEN exclusion_violation THEN
    UPDATE public.payment_attempts
    SET reconciliation_status = 'unit_unavailable',
        reconciliation_notes = 'Unit reservation conflicted with another active booking during confirmation',
        updated_at = now()
    WHERE id = p_attempt_id;

    -- The payment was captured but this booking cannot be confirmed. Release
    -- its pending hold so it does not block the winning reservation or invite
    -- the student to pay again.
    UPDATE public.bookings
    SET status='expired', hold_expires_at=NULL, updated_at=now()
    WHERE id=v_attempt.booking_id
      AND status IN ('pending_payment','payment_processing');

    IF FOUND THEN
      INSERT INTO public.booking_status_history(
        booking_id, previous_status, new_status, changed_by, reason, source
      ) VALUES (
        v_attempt.booking_id, v_booking.status, 'expired', NULL,
        'Payment received but unit reservation could not be confirmed', 'system'
      );
    END IF;

    INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
    VALUES ('payment.late_success', NULL, 'payment_attempt', p_attempt_id, 'critical',
      jsonb_build_object('reconciliation_status', 'unit_unavailable',
        'reason', 'booking_items_no_overlap_active exclusion constraint'));
    RETURN v_attempt.booking_id;
  END;

  INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('payment.success', NULL, 'booking', v_attempt.booking_id, 'info',
    jsonb_build_object('payment_attempt_id', p_attempt_id,
      'reference', v_provider_ref, 'amount_kobo', v_provider_amt));

  RETURN v_attempt.booking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.process_verified_payment(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_verified_payment(uuid, jsonb) TO service_role;

-- Failed/abandoned/reversed states are not downgraded by a delayed failure
-- event. A later verified success can still settle a failed attempt (the
-- success RPC deliberately permits it), but a failure event is only allowed
-- to transition an unresolved attempt.
CREATE OR REPLACE FUNCTION public.record_payment_failure(
  p_attempt_id uuid,
  p_failure_reason text,
  p_provider_data jsonb DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_attempt public.payment_attempts;
BEGIN
  IF p_attempt_id IS NULL OR p_failure_reason IS NULL
     OR length(btrim(p_failure_reason)) = 0
     OR length(p_failure_reason) > 1000 THEN
    RAISE EXCEPTION USING errcode='22023', message='Invalid payment failure input';
  END IF;

  SELECT * INTO v_attempt
  FROM public.payment_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found'; END IF;

  IF v_attempt.status NOT IN ('initialized', 'pending', 'processing') THEN
    RETURN v_attempt.booking_id;
  END IF;

  UPDATE public.payment_attempts
  SET status = 'failed',
      failure_reason = p_failure_reason,
      provider_response = coalesce(p_provider_data, provider_response),
      updated_at = now()
  WHERE id = p_attempt_id;

  INSERT INTO public.audit_logs(action, actor_user_id, resource_type, resource_id, severity, new_value)
  VALUES ('payment.failed', NULL, 'payment_attempt', p_attempt_id, 'warning',
    jsonb_build_object('reason', p_failure_reason));

  RETURN v_attempt.booking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_payment_failure(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_failure(uuid, text, jsonb) TO service_role;

DO $assert$
BEGIN
  IF pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure)
      NOT ILIKE '%sibling.status = ''success''%' THEN
    RAISE EXCEPTION 'Duplicate successful-attempt guard missing';
  END IF;
  IF pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure)
      NOT ILIKE '%v_booking.status NOT IN (''pending_payment'', ''payment_processing'')%' THEN
    RAISE EXCEPTION 'Payable booking state guard missing';
  END IF;
  IF has_function_privilege('authenticated', 'public.process_verified_payment(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated must not execute payment settlement RPC';
  END IF;
  IF has_function_privilege('authenticated', 'public.record_payment_failure(uuid,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated must not execute payment failure RPC';
  END IF;
END
$assert$;

COMMIT;
