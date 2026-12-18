BEGIN;

CREATE OR REPLACE FUNCTION public.request_student_refund(
  p_booking_id uuid,
  p_payment_attempt_id uuid,
  p_reason text,
  p_details text
)
RETURNS TABLE(refund_id uuid,support_ticket_id uuid,amount_kobo bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth'
AS $function$
DECLARE
  v_actor uuid;
  v_booking_reference text;
  v_payment_reference text;
  v_amount bigint;
  v_currency text;
  v_ticket uuid;
  v_refund uuid;
BEGIN
  v_actor:=public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor,'support.tickets.create') THEN
    RAISE EXCEPTION 'Not authorized to request a refund';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'Invalid refund reason';
  END IF;
  IF p_details IS NULL OR length(btrim(p_details)) NOT BETWEEN 10 AND 3000 THEN
    RAISE EXCEPTION 'Refund details must be 10 to 3000 characters';
  END IF;

  SELECT b.reference,pa.reference,pa.amount_kobo,upper(pa.currency)
  INTO v_booking_reference,v_payment_reference,v_amount,v_currency
  FROM public.bookings b
  JOIN public.payment_attempts pa ON pa.booking_id=b.id
  WHERE b.id=p_booking_id
    AND b.student_id=v_actor
    AND pa.student_id=v_actor
    AND pa.id=p_payment_attempt_id
    AND pa.status::text='success'
    AND pa.provider_verified_at IS NOT NULL
    AND pa.reconciliation_status::text IN('ok','late_payment','unit_unavailable')
  FOR UPDATE OF pa;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A reconciled provider-verified successful payment for this booking was not found';
  END IF;
  IF v_currency IS DISTINCT FROM 'NGN' THEN
    RAISE EXCEPTION 'Payment currency requires finance reconciliation before refund';
  END IF;
  IF v_amount IS NULL OR v_amount<=0 THEN
    RAISE EXCEPTION 'Payment amount is not refundable';
  END IF;
  IF EXISTS(SELECT 1 FROM public.refunds WHERE payment_attempt_id=p_payment_attempt_id) THEN
    RAISE EXCEPTION 'A refund request already exists for this payment';
  END IF;

  v_ticket:=public.create_ticket(
    'Refund request — '||v_booking_reference,
    'Reason: '||p_reason||E'\n\n'||btrim(p_details)||E'\n\nPayment reference: '||v_payment_reference,
    'refund_enquiry'::public.ticket_category,
    'normal'::public.ticket_priority,
    'student',
    p_booking_id,
    p_payment_attempt_id,
    null,null,null
  );

  INSERT INTO public.refunds(
    booking_id,payment_attempt_id,support_ticket_id,amount_kobo,status,reason,requested_by
  ) VALUES (
    p_booking_id,p_payment_attempt_id,v_ticket,v_amount,'pending',p_reason,v_actor
  ) RETURNING id INTO v_refund;

  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
  VALUES('refund.requested',v_actor,'refund',v_refund,'info',
    jsonb_build_object(
      'booking_id',p_booking_id,
      'payment_attempt_id',p_payment_attempt_id,
      'support_ticket_id',v_ticket,
      'amount_kobo',v_amount
    ));

  RETURN QUERY SELECT v_refund,v_ticket,v_amount;
END;
$function$;

COMMIT;
