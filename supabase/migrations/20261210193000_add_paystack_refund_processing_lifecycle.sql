-- Paystack refund submission state, verified destination bank id, and service-only RPCs.
BEGIN;
ALTER TABLE public.refund_destinations ADD COLUMN IF NOT EXISTS provider_bank_id text;
ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS provider_status text,
  ADD COLUMN IF NOT EXISTS provider_refund_id text,
  ADD COLUMN IF NOT EXISTS provider_refund_reference text,
  ADD COLUMN IF NOT EXISTS provider_response jsonb,
  ADD COLUMN IF NOT EXISTS provider_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS provider_failure_reason text,
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_started_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS provider_attempt_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_provider_status_check;
ALTER TABLE public.refunds ADD CONSTRAINT refunds_provider_status_check CHECK (provider_status IS NULL OR provider_status IN ('submitting','submission_unknown','pending','processing','needs-attention','failed','processed'));
CREATE INDEX IF NOT EXISTS refunds_provider_status_idx ON public.refunds(provider_status, provider_updated_at DESC) WHERE provider_status IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS refunds_provider_refund_reference_uidx ON public.refunds(provider_refund_reference) WHERE provider_refund_reference IS NOT NULL;
COMMENT ON COLUMN public.refunds.provider_status IS 'Paystack processor state; refunds.status remains the internal approval state.';
COMMENT ON COLUMN public.refunds.provider_response IS 'Filtered provider response/event payload; never expose through Student APIs.';
COMMENT ON COLUMN public.refunds.provider_refund_reference IS 'Unique NetLodge correlation marker stored in Paystack merchant_note; not a Paystack-generated reference.';

-- A refund is allowed only for a provider-verified successful NGN payment.
-- Use the amount reported by Paystack, not a client-supplied amount.
CREATE OR REPLACE FUNCTION public.request_student_refund(p_booking_id uuid,p_payment_attempt_id uuid,p_reason text,p_details text)
RETURNS TABLE(refund_id uuid,support_ticket_id uuid,amount_kobo bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
DECLARE
  v_actor uuid; v_booking_reference text; v_payment_reference text; v_amount bigint; v_currency text; v_ticket uuid; v_refund uuid;
BEGIN
  v_actor := public.self_profile_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_account_active(v_actor) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(v_actor,'support.tickets.create') THEN RAISE EXCEPTION 'Not authorized to request a refund'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 80 THEN RAISE EXCEPTION 'Invalid refund reason'; END IF;
  IF p_details IS NULL OR length(btrim(p_details)) NOT BETWEEN 10 AND 3000 THEN RAISE EXCEPTION 'Refund details must be 10 to 3000 characters'; END IF;
  SELECT b.reference,pa.reference,coalesce(nullif(pa.provider_response->>'total_charged','')::bigint,nullif(pa.provider_response->>'amount','')::bigint,pa.amount_kobo),upper(coalesce(pa.provider_response->>'currency',pa.currency))
    INTO v_booking_reference,v_payment_reference,v_amount,v_currency
  FROM public.bookings b JOIN public.payment_attempts pa ON pa.booking_id=b.id
  WHERE b.id=p_booking_id AND b.student_id=v_actor AND pa.student_id=v_actor AND pa.id=p_payment_attempt_id
    AND pa.status::text='success' AND pa.provider_verified_at IS NOT NULL FOR UPDATE OF pa;
  IF NOT FOUND THEN RAISE EXCEPTION 'A provider-verified successful payment for this booking was not found'; END IF;
  IF v_currency IS DISTINCT FROM 'NGN' THEN RAISE EXCEPTION 'Payment currency requires finance reconciliation before refund'; END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN RAISE EXCEPTION 'Payment amount is not refundable'; END IF;
  IF EXISTS(SELECT 1 FROM public.refunds WHERE payment_attempt_id=p_payment_attempt_id) THEN RAISE EXCEPTION 'A refund request already exists for this payment'; END IF;
  v_ticket := public.create_ticket('Refund request — '||v_booking_reference,'Reason: '||p_reason||E'\n\n'||btrim(p_details)||E'\n\nPayment reference: '||v_payment_reference,'refund_enquiry'::public.ticket_category,'normal'::public.ticket_priority,'student',p_booking_id,p_payment_attempt_id,null,null,null);
  INSERT INTO public.refunds(booking_id,payment_attempt_id,support_ticket_id,amount_kobo,status,reason,requested_by)
  VALUES(p_booking_id,p_payment_attempt_id,v_ticket,v_amount,'pending',p_reason,v_actor) RETURNING id INTO v_refund;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
  VALUES('refund.requested',v_actor,'refund',v_refund,'info',jsonb_build_object('booking_id',p_booking_id,'payment_attempt_id',p_payment_attempt_id,'support_ticket_id',v_ticket,'amount_kobo',v_amount));
  RETURN QUERY SELECT v_refund,v_ticket,v_amount;
END;
$function$;
CREATE OR REPLACE FUNCTION public.mark_stale_paystack_refund_submission_unknown(p_refund_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
BEGIN
  IF p_refund_id IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Refund id is required'; END IF;
  UPDATE public.refunds
  SET provider_status='submission_unknown',
      provider_failure_reason='Refund submission claim expired; provider reference must be reconciled',
      provider_updated_at=now()
  WHERE id=p_refund_id
    AND provider_status='submitting'
    AND processing_started_at < now()-interval '5 minutes';
  IF FOUND THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.reconciliation_exception',NULL,'refund',p_refund_id,'critical',
      jsonb_build_object('event','stale_paystack_refund_submission_claim'));
    RETURN p_refund_id;
  END IF;
  IF EXISTS(SELECT 1 FROM public.refunds WHERE id=p_refund_id AND provider_status='submission_unknown') THEN
    RETURN p_refund_id;
  END IF;
  RAISE EXCEPTION 'Refund submission claim is not stale';
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_stale_paystack_refund_submission_unknown(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mark_stale_paystack_refund_submission_unknown(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.request_student_refund(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_student_refund(uuid,uuid,text,text) TO authenticated;

-- Atomically claim an approved refund before calling the external provider.
DROP FUNCTION IF EXISTS public.claim_paystack_refund_initiation(uuid,uuid,text,uuid);
CREATE FUNCTION public.claim_paystack_refund_initiation(p_refund_id uuid,p_actor_id uuid,p_user_agent text DEFAULT NULL,p_correlation_id uuid DEFAULT NULL)
RETURNS TABLE(refund_id uuid,payment_reference text,amount_kobo bigint,currency text,provider_refund_reference text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
DECLARE v_refund public.refunds; v_payment public.payment_attempts; v_provider_amount bigint; v_refund_reference text;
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
  IF v_refund.amount_kobo <= 0 OR v_refund.amount_kobo > v_provider_amount THEN RAISE EXCEPTION 'Refund amount exceeds verified provider payment amount'; END IF;
  v_refund_reference := coalesce(v_refund.provider_refund_reference,'NLREF-'||replace(v_refund.id::text,'-',''));
  UPDATE public.refunds SET provider_status='submitting',provider_refund_reference=v_refund_reference,processing_started_at=now(),processing_started_by=p_actor_id,provider_attempt_count=provider_attempt_count+1,provider_failure_reason=NULL WHERE id=p_refund_id;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value,user_agent,correlation_id)
  VALUES('finance.reconciliation_exception',p_actor_id,'refund',p_refund_id,'warning',jsonb_build_object('event','paystack_refund_submission_started','payment_reference',v_payment.reference,'amount_kobo',v_refund.amount_kobo),p_user_agent,p_correlation_id);
  RETURN QUERY SELECT p_refund_id,v_payment.reference,v_refund.amount_kobo,v_refund.currency,v_refund_reference;
END;
$function$;

-- Claim a needs-attention refund retry only when verified bank details exist.
CREATE OR REPLACE FUNCTION public.claim_paystack_refund_retry(p_refund_id uuid,p_actor_id uuid,p_user_agent text DEFAULT NULL,p_correlation_id uuid DEFAULT NULL)
RETURNS TABLE(refund_id uuid,provider_refund_id text,support_ticket_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
DECLARE v_refund public.refunds; v_bank_id text;
BEGIN
  IF p_refund_id IS NULL OR p_actor_id IS NULL THEN RAISE EXCEPTION USING errcode='22023',message='Invalid refund retry input'; END IF;
  IF NOT public.is_account_active(p_actor_id) THEN RAISE EXCEPTION 'Account not active'; END IF;
  IF NOT public.has_permission(p_actor_id,'finance.refunds.initiate') THEN RAISE EXCEPTION 'Missing permission: finance.refunds.initiate'; END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status <> 'approved' OR v_refund.provider_status <> 'needs-attention' OR v_refund.provider_refund_id IS NULL OR v_refund.support_ticket_id IS NULL THEN RAISE EXCEPTION 'Refund is not awaiting customer bank details'; END IF;
  SELECT rd.provider_bank_id INTO v_bank_id FROM public.refund_destinations rd WHERE rd.support_ticket_id=v_refund.support_ticket_id AND rd.requester_id=v_refund.requested_by;
  IF v_bank_id IS NULL OR v_bank_id='' OR translate(v_bank_id,'0123456789','') <> '' THEN RAISE EXCEPTION 'Verified refund bank details are missing or unsupported'; END IF;
  UPDATE public.refunds SET provider_status='submitting',processing_started_at=now(),processing_started_by=p_actor_id,provider_attempt_count=provider_attempt_count+1,provider_failure_reason=NULL WHERE id=p_refund_id;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value,user_agent,correlation_id)
  VALUES('finance.reconciliation_exception',p_actor_id,'refund',p_refund_id,'warning',jsonb_build_object('event','paystack_refund_retry_started','provider_refund_id',v_refund.provider_refund_id),p_user_agent,p_correlation_id);
  RETURN QUERY SELECT p_refund_id,v_refund.provider_refund_id,v_refund.support_ticket_id;
END;
$function$;

-- Persist the provider response without allowing a webhook to be overwritten.
CREATE OR REPLACE FUNCTION public.record_paystack_refund_submission(p_refund_id uuid,p_provider_refund_id text,p_provider_refund_reference text,p_provider_status text,p_provider_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
DECLARE v_refund public.refunds;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_provider_response IS NULL OR jsonb_typeof(p_provider_response)<>'object' THEN RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund response'; END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.provider_status IN ('pending','processing','needs-attention','failed','processed') THEN RETURN p_refund_id; END IF;
  IF v_refund.provider_status NOT IN ('submitting','submission_unknown') THEN RAISE EXCEPTION 'Refund submission is not currently claimed or awaiting reconciliation'; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_response,provider_submitted_at=coalesce(provider_submitted_at,now()),provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_response->>'message','Paystack refund request failed') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',v_refund.amount_kobo));
  END IF;
  RETURN p_refund_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.mark_paystack_refund_submission_unknown(p_refund_id uuid,p_failure_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,public,auth AS $function$
BEGIN
  IF p_refund_id IS NULL OR p_failure_reason IS NULL OR length(btrim(p_failure_reason))=0 THEN RAISE EXCEPTION USING errcode='22023',message='Invalid unknown refund submission input'; END IF;
  UPDATE public.refunds SET provider_status='submission_unknown',provider_failure_reason=left(p_failure_reason,1000),provider_updated_at=now() WHERE id=p_refund_id AND provider_status='submitting';
  IF NOT FOUND THEN
    IF EXISTS(SELECT 1 FROM public.refunds WHERE id=p_refund_id AND provider_status IN ('submission_unknown','pending','processing','needs-attention','failed','processed')) THEN RETURN p_refund_id; END IF;
    RAISE EXCEPTION 'Refund submission claim not found';
  END IF;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('finance.reconciliation_exception',NULL,'refund',p_refund_id,'critical',jsonb_build_object('event','paystack_refund_submission_unknown','reason',left(p_failure_reason,500)));
  RETURN p_refund_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_student_refund(uuid,uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_student_refund(uuid,uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.claim_paystack_refund_initiation(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_paystack_refund_retry(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.record_paystack_refund_submission(uuid,text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.mark_paystack_refund_submission_unknown(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_paystack_refund_initiation(uuid,uuid,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_paystack_refund_retry(uuid,uuid,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_paystack_refund_submission(uuid,text,text,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_paystack_refund_submission_unknown(uuid,text) TO service_role;
COMMIT;