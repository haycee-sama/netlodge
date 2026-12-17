BEGIN;

CREATE OR REPLACE FUNCTION public.claim_paystack_refund_initiation(p_refund_id uuid, p_actor_id uuid, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(refund_id uuid, payment_reference text, amount_kobo bigint, currency text, provider_refund_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_payment public.payment_attempts; v_allocation public.booking_financial_allocations; v_provider_amount bigint; v_requested_amount bigint; v_provider_fee bigint; v_refund_reference text;
BEGIN
  IF p_refund_id IS NULL OR p_actor_id IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Invalid refund initiation input'; END IF;
  IF NOT public.is_account_active(p_actor_id) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(p_actor_id,'finance.refunds.initiate') THEN RAISE EXCEPTION 'Missing permission: finance.refunds.initiate'; END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status <> 'approved' THEN RAISE EXCEPTION 'Refund must be approved before Paystack initiation'; END IF;
  IF v_refund.provider_status IN ('submitting','submission_unknown','pending','processing','needs-attention','processed') THEN RAISE EXCEPTION 'Refund has already been submitted or requires reconciliation'; END IF;
  IF v_refund.provider_status='failed' AND v_refund.provider_refund_id IS NOT NULL THEN RAISE EXCEPTION 'Provider refund failed; do not create another refund automatically'; END IF;
  SELECT * INTO v_payment FROM public.payment_attempts WHERE id=v_refund.payment_attempt_id FOR UPDATE;
  IF NOT FOUND OR v_payment.provider_verified_at IS NULL OR v_payment.status::text <> 'success' THEN RAISE EXCEPTION 'Refund does not reference a provider-verified successful payment'; END IF;
  v_provider_amount := coalesce(nullif(v_payment.provider_response->>'total_charged','')::bigint,nullif(v_payment.provider_response->>'amount','')::bigint,v_payment.amount_kobo);
  v_requested_amount := coalesce(nullif(v_payment.provider_response->>'amount','')::bigint,nullif(v_payment.provider_response->>'requested_amount','')::bigint,v_payment.amount_kobo);
  v_provider_fee := coalesce(nullif(v_payment.provider_response->>'fees','')::bigint,0);
  IF upper(v_payment.currency) <> 'NGN' THEN
    RAISE EXCEPTION 'Only NGN refunds are supported by the financial ledger';
  END IF;
  IF v_refund.amount_kobo <= 0 OR v_refund.amount_kobo <> v_provider_amount
     OR v_requested_amount <> v_payment.amount_kobo
     OR v_refund.amount_kobo - v_requested_amount <> v_provider_fee THEN
    RAISE EXCEPTION 'Refund must match the full verified Paystack transaction, requested booking amount and provider fee';
  END IF;
  SELECT * INTO v_allocation
  FROM public.booking_financial_allocations
  WHERE booking_id = v_refund.booking_id;
  IF FOUND AND v_allocation.total_kobo <> v_requested_amount THEN
    RAISE EXCEPTION 'Refund requested amount does not match the immutable booking allocation; manual reconciliation is required'
      USING ERRCODE='23514';
  END IF;
  IF NOT FOUND AND v_payment.reconciliation_status::text NOT IN ('late_payment','unit_unavailable') THEN
    RAISE EXCEPTION 'Only a confirmed allocation or a verified late-payment exception can be refunded automatically'
      USING ERRCODE='23514';
  END IF;
  IF NOT FOUND AND EXISTS (
    SELECT 1 FROM public.financial_ledger_entries
    WHERE booking_id = v_refund.booking_id AND source_type <> 'late_payment_receipt'
  ) THEN
    RAISE EXCEPTION 'Booking has incomplete ledger entries; manual reconciliation is required'
      USING ERRCODE='23514';
  END IF;
  v_refund_reference := coalesce(v_refund.provider_refund_reference,'NLREF-'||replace(v_refund.id::text,'-',''));
  UPDATE public.refunds SET provider_status='submitting',provider_refund_reference=v_refund_reference,processing_started_at=now(),processing_started_by=p_actor_id,provider_attempt_count=provider_attempt_count+1,provider_failure_reason=NULL WHERE id=p_refund_id;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value,user_agent,correlation_id)
  VALUES('finance.reconciliation_exception',p_actor_id,'refund',p_refund_id,'warning',jsonb_build_object('event','paystack_refund_submission_started','payment_reference',v_payment.reference,'amount_kobo',v_refund.amount_kobo),p_user_agent,p_correlation_id);
  RETURN QUERY SELECT p_refund_id,v_payment.reference,v_refund.amount_kobo,v_refund.currency,v_refund_reference;
END;
$function$;


CREATE OR REPLACE FUNCTION public.record_paystack_refund_submission(p_refund_id uuid, p_provider_refund_id text, p_provider_refund_reference text, p_provider_status text, p_provider_response jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_ledger_transaction_id uuid;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_provider_response IS NULL OR jsonb_typeof(p_provider_response)<>'object' THEN RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund response'; END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status NOT IN ('approved','processed') THEN
    RAISE EXCEPTION 'Refund must be approved before provider status can be recorded' USING ERRCODE='23514';
  END IF;
  IF v_refund.provider_status IN ('pending','processing','needs-attention','failed','processed') THEN
    IF v_refund.provider_status = 'processed' THEN
      PERFORM private.post_refund_ledger_reversal(p_refund_id);
    END IF;
    RETURN p_refund_id;
  END IF;
  IF v_refund.provider_status NOT IN ('submitting','submission_unknown') THEN RAISE EXCEPTION 'Refund submission is not currently claimed or awaiting reconciliation'; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_response,provider_submitted_at=coalesce(provider_submitted_at,now()),provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_response->>'message','Paystack refund request failed') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    v_ledger_transaction_id := private.post_refund_ledger_reversal(p_refund_id);
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',
      jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',v_refund.amount_kobo,
        'ledger_reversal_transaction_id',v_ledger_transaction_id));
  END IF;
  RETURN p_refund_id;
END;
$function$;


CREATE OR REPLACE FUNCTION public.record_paystack_refund_webhook(p_refund_id uuid, p_provider_status text, p_provider_refund_id text, p_provider_refund_reference text, p_amount_kobo bigint, p_currency text, p_provider_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_ledger_transaction_id uuid;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_amount_kobo IS NULL OR p_amount_kobo<=0 OR upper(coalesce(p_currency,''))<>'NGN' OR p_provider_payload IS NULL OR jsonb_typeof(p_provider_payload)<>'object' THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund webhook';
  END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status NOT IN ('approved','processed') THEN
    RAISE EXCEPTION 'Refund must be approved before accepting a provider refund event' USING ERRCODE='23514';
  END IF;
  IF nullif(p_provider_refund_reference,'') IS NOT NULL
     AND nullif(v_refund.provider_refund_reference,'') IS NOT NULL
     AND lower(p_provider_refund_reference) <> lower(v_refund.provider_refund_reference) THEN
    RAISE EXCEPTION 'Paystack refund reference mismatch' USING ERRCODE='22023';
  END IF;
  IF p_amount_kobo<>v_refund.amount_kobo OR upper(v_refund.currency)<>upper(p_currency) THEN RAISE EXCEPTION USING errcode='22023',message='Paystack refund amount or currency mismatch'; END IF;
  IF v_refund.provider_status='processed' THEN
    PERFORM private.post_refund_ledger_reversal(p_refund_id);
    RETURN p_refund_id;
  END IF;
  IF v_refund.provider_status='failed' AND p_provider_status<>'processed' THEN RETURN p_refund_id; END IF;
  IF v_refund.provider_status IN ('processing','needs-attention') AND p_provider_status='pending' THEN RETURN p_refund_id; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_payload,provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_payload->>'message','Paystack reported refund failure') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    v_ledger_transaction_id := private.post_refund_ledger_reversal(p_refund_id);
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',
      jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',p_amount_kobo,
        'ledger_reversal_transaction_id',v_ledger_transaction_id));
  ELSIF p_provider_status='failed' THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('finance.reconciliation_exception',NULL,'refund',p_refund_id,'critical',jsonb_build_object('event','paystack_refund_failed','provider_refund_id',p_provider_refund_id));
  END IF;
  RETURN p_refund_id;
END;
$function$;

COMMIT;
