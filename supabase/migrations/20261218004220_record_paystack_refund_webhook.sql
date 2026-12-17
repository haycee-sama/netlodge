BEGIN;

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
