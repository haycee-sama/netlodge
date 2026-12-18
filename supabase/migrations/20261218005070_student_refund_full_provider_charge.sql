-- Refund requests must use the full provider-captured amount, not only the
-- original booking amount. The booking allocation is reversed separately;
-- any non-refundable Paystack fee is journaled as NetLodge processing expense.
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
  v_attempt_amount bigint;
  v_requested_amount bigint;
  v_provider_amount bigint;
  v_provider_fee bigint;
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

  SELECT
    b.reference,
    pa.reference,
    pa.amount_kobo,
    upper(pa.currency),
    coalesce(
      nullif(pa.provider_response->>'total_charged','')::bigint,
      nullif(pa.provider_response->>'amount','')::bigint,
      pa.amount_kobo
    ),
    coalesce(
      nullif(pa.provider_response->>'amount','')::bigint,
      nullif(pa.provider_response->>'requested_amount','')::bigint,
      pa.amount_kobo
    ),
    coalesce(nullif(pa.provider_response->>'fees','')::bigint,0)
  INTO
    v_booking_reference,
    v_payment_reference,
    v_attempt_amount,
    v_currency,
    v_provider_amount,
    v_requested_amount,
    v_provider_fee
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

  -- The requested amount must still equal the immutable booking payment
  -- attempt. The refund amount, however, is the full provider-captured charge.
  IF v_attempt_amount IS NULL OR v_attempt_amount<=0
     OR v_requested_amount IS DISTINCT FROM v_attempt_amount
     OR v_provider_amount IS NULL OR v_provider_amount<=0
     OR v_provider_amount<v_requested_amount
     OR v_provider_amount-v_requested_amount IS DISTINCT FROM v_provider_fee THEN
    RAISE EXCEPTION 'Verified payment amount and provider fee require finance reconciliation before refund'
      USING ERRCODE='23514';
  END IF;
  v_amount:=v_provider_amount;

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
      'amount_kobo',v_amount,
      'booking_amount_kobo',v_requested_amount,
      'provider_fee_kobo',v_provider_fee
    ));

  RETURN QUERY SELECT v_refund,v_ticket,v_amount;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_student_refund(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_student_refund(uuid,uuid,text,text) TO authenticated,service_role;

DO $assert$
BEGIN
  IF pg_get_functiondef('public.request_student_refund(uuid,uuid,text,text)'::regprocedure)
       NOT ILIKE '%provider_response->>''total_charged''%' THEN
    RAISE EXCEPTION 'Student refund RPC must derive the full provider-captured amount';
  END IF;
  IF has_function_privilege('anon','public.request_student_refund(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous execution of student refund RPC must remain revoked';
  END IF;
  IF NOT has_function_privilege('authenticated','public.request_student_refund(uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated student refund RPC grant is missing';
  END IF;
END;
$assert$;

COMMIT;
