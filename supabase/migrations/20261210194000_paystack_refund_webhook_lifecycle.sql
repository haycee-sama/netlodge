-- Extend Paystack webhook claims and apply signed refund status events idempotently.
BEGIN;
CREATE OR REPLACE FUNCTION public.record_paystack_refund_webhook(p_refund_id uuid,p_provider_status text,p_provider_refund_id text,p_provider_refund_reference text,p_amount_kobo bigint,p_currency text,p_provider_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
DECLARE v_refund public.refunds;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_amount_kobo IS NULL OR p_amount_kobo<=0 OR upper(coalesce(p_currency,''))<>'NGN' OR p_provider_payload IS NULL OR jsonb_typeof(p_provider_payload)<>'object' THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund webhook';
  END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF p_amount_kobo<>v_refund.amount_kobo OR upper(v_refund.currency)<>upper(p_currency) THEN RAISE EXCEPTION USING errcode='22023',message='Paystack refund amount or currency mismatch'; END IF;
  IF v_refund.provider_status='processed' THEN RETURN p_refund_id; END IF;
  IF v_refund.provider_status='failed' AND p_provider_status<>'processed' THEN RETURN p_refund_id; END IF;
  IF v_refund.provider_status IN ('processing','needs-attention') AND p_provider_status='pending' THEN RETURN p_refund_id; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_payload,provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_payload->>'message','Paystack reported refund failure') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',p_amount_kobo));
  ELSIF p_provider_status='failed' THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('finance.reconciliation_exception',NULL,'refund',p_refund_id,'critical',jsonb_build_object('event','paystack_refund_failed','provider_refund_id',p_provider_refund_id));
  END IF;
  RETURN p_refund_id;
END;
$function$;

-- A signed refund event identifies the original payment with transaction_reference.
CREATE OR REPLACE FUNCTION public.claim_paystack_webhook(p_event_type text,p_reference text,p_raw_payload jsonb)
RETURNS TABLE(event_id uuid,claimed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public AS $function$
DECLARE v_id uuid; v_claimed boolean:=false;
BEGIN
  IF p_event_type NOT IN ('charge.success','charge.failed','refund.pending','refund.processing','refund.needs-attention','refund.failed','refund.processed') OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 200 OR p_raw_payload IS NULL OR octet_length(p_raw_payload::text)>262144 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack webhook claim';
  END IF;
  INSERT INTO public.webhook_events(event_type,reference,raw_payload,signature_valid,processing_result,processing_started_at,processing_attempts)
  VALUES(p_event_type,p_reference,p_raw_payload,true,'processing',now(),1)
  ON CONFLICT(event_type,reference) DO UPDATE SET raw_payload=EXCLUDED.raw_payload,signature_valid=true,processing_result='processing',processing_started_at=now(),processing_attempts=public.webhook_events.processing_attempts+1,processed_at=NULL,last_processing_error=NULL
  WHERE public.webhook_events.processed_at IS NULL AND (public.webhook_events.processing_started_at IS NULL OR public.webhook_events.processing_started_at<now()-interval '5 minutes')
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN v_claimed:=true; ELSE SELECT w.id INTO v_id FROM public.webhook_events w WHERE w.event_type=p_event_type AND w.reference=p_reference; END IF;
  RETURN QUERY SELECT v_id,v_claimed;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_paystack_refund_webhook(uuid,text,text,text,bigint,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_paystack_refund_webhook(uuid,text,text,text,bigint,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.claim_paystack_webhook(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_paystack_webhook(text,text,jsonb) TO service_role;
DO $assert$ BEGIN
  IF has_function_privilege('authenticated','public.record_paystack_refund_webhook(uuid,text,text,text,bigint,text,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.claim_paystack_webhook(text,text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Authenticated cannot execute Paystack webhook RPCs'; END IF;
END $assert$;
COMMIT;