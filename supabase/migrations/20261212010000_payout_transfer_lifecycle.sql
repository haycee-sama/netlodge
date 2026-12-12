-- NetLodge payout execution lifecycle.
-- Payouts remain disabled at the application feature flag until TEST transfer
-- verification and reconciliation are signed off. This migration establishes
-- the server-side state machine and immutable double-entry execution record.

BEGIN;

-- A client must never be able to forge is_verified or a Paystack recipient
-- code. Only the server-side account-resolution flow may write bank_accounts.
DROP POLICY IF EXISTS bank_accounts_insert_own ON public.bank_accounts;
DROP POLICY IF EXISTS bank_accounts_update_own ON public.bank_accounts;
DROP POLICY IF EXISTS bank_accounts_delete_own ON public.bank_accounts;
REVOKE INSERT, UPDATE, DELETE ON public.bank_accounts FROM anon, authenticated;
GRANT SELECT ON public.bank_accounts TO authenticated;

ALTER TABLE public.payout_requests
  ADD COLUMN IF NOT EXISTS transfer_reference text,
  ADD COLUMN IF NOT EXISTS transfer_code text,
  ADD COLUMN IF NOT EXISTS transfer_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS transfer_error text,
  ADD COLUMN IF NOT EXISTS executed_at timestamptz,
  ADD COLUMN IF NOT EXISTS executed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT;

ALTER TABLE public.payout_requests
  DROP CONSTRAINT IF EXISTS payout_review_consistent_check;

ALTER TABLE public.payout_requests
  ADD CONSTRAINT payout_review_consistent_check CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL
      AND executed_at IS NULL AND executed_by IS NULL)
    OR
    (status IN ('approved','rejected') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
      AND executed_at IS NULL AND executed_by IS NULL)
    OR
    (status = 'cancelled')
    OR
    (status = 'executed' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
      AND executed_at IS NOT NULL AND executed_by IS NOT NULL AND transfer_status = 'success')
  );

ALTER TABLE public.payout_requests
  ADD CONSTRAINT payout_transfer_status_check
  CHECK (transfer_status IN ('not_started','initiating','pending','unknown','success','failed','reversed'));

CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_transfer_reference_uidx
  ON public.payout_requests(transfer_reference)
  WHERE transfer_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.payout_transfer_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES public.payout_requests(id) ON DELETE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  reference text NOT NULL UNIQUE,
  recipient_code text NOT NULL,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  currency text NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status text NOT NULL DEFAULT 'initiating'
    CHECK (status IN ('initiating','pending','unknown','success','failed','reversed')),
  transfer_code text,
  provider_response jsonb,
  failure_reason text,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payout_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS payout_transfer_attempts_payout_idx
  ON public.payout_transfer_attempts(payout_id, attempt_number DESC);

ALTER TABLE public.payout_transfer_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payout_transfer_attempts FROM anon, authenticated;
GRANT ALL ON public.payout_transfer_attempts TO service_role;
DROP POLICY IF EXISTS payout_transfer_attempts_service_role ON public.payout_transfer_attempts;
CREATE POLICY payout_transfer_attempts_service_role
  ON public.payout_transfer_attempts FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- A payout must point to a verified bank account owned by its requester.
-- bank_accounts.verification_reference stores the Paystack transfer recipient code;
-- no raw bank details are copied into payout_requests.
CREATE OR REPLACE FUNCTION public.enforce_payout_verified_bank_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_bank_id uuid;
  v_verified boolean;
  v_recipient_code text;
BEGIN
  IF NEW.bank_account_ref IS NULL OR btrim(NEW.bank_account_ref) = '' THEN
    RAISE EXCEPTION 'A verified bank account is required for payout requests' USING ERRCODE='23514';
  END IF;
  BEGIN
    v_bank_id := NEW.bank_account_ref::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Bank account reference must identify a saved bank account' USING ERRCODE='22023';
  END;
  SELECT is_verified, verification_reference
    INTO v_verified, v_recipient_code
  FROM public.bank_accounts
  WHERE id = v_bank_id AND user_id = NEW.request_user_id;
  IF NOT FOUND OR NOT coalesce(v_verified,false) OR nullif(btrim(v_recipient_code),'') IS NULL THEN
    RAISE EXCEPTION 'Select a verified bank account belonging to the payout requester' USING ERRCODE='23514';
  END IF;
  NEW.bank_account_ref := v_bank_id::text;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS payout_requests_verified_bank_account ON public.payout_requests;
CREATE TRIGGER payout_requests_verified_bank_account
  BEFORE INSERT OR UPDATE OF bank_account_ref, request_user_id
  ON public.payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payout_verified_bank_account();

-- Prepare one idempotent transfer attempt. A retry after a definitive failed or
-- reversed transfer receives a new reference; an in-flight/unknown attempt is
-- returned unchanged and must be verified before another transfer can begin.
CREATE OR REPLACE FUNCTION public.prepare_payout_transfer(
  p_payout_id uuid,
  p_actor_user_id uuid
)
RETURNS TABLE(
  attempt_id uuid,
  transfer_reference text,
  recipient_code text,
  amount_kobo bigint,
  currency text,
  attempt_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_payout public.payout_requests;
  v_recipient_code text;
  v_bank_id uuid;
  v_latest public.payout_transfer_attempts;
  v_attempt_no integer;
  v_reference text;
  v_attempt_id uuid;
BEGIN
  IF p_actor_user_id IS NULL
     OR NOT public.is_account_active(p_actor_user_id)
     OR NOT public.has_permission(p_actor_user_id, 'finance.payouts.approve') THEN
    RAISE EXCEPTION 'Payout execution permission required' USING ERRCODE='42501';
  END IF;

  SELECT * INTO v_payout
  FROM public.payout_requests
  WHERE id = p_payout_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout request not found' USING ERRCODE='P0002'; END IF;
  IF v_payout.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved payouts can be executed (status: %)', v_payout.status USING ERRCODE='23514';
  END IF;
  IF v_payout.request_user_id = v_payout.reviewed_by OR v_payout.reviewed_by IS NULL THEN
    RAISE EXCEPTION 'Payout maker-checker review is incomplete' USING ERRCODE='23514';
  END IF;

  BEGIN
    v_bank_id := v_payout.bank_account_ref::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Payout does not reference a saved verified bank account' USING ERRCODE='23514';
  END;
  SELECT verification_reference INTO v_recipient_code
  FROM public.bank_accounts
  WHERE id = v_bank_id
    AND user_id = v_payout.request_user_id
    AND is_verified = true;
  IF NOT FOUND OR nullif(btrim(v_recipient_code),'') IS NULL THEN
    RAISE EXCEPTION 'Verified Paystack transfer recipient is unavailable' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_latest
  FROM public.payout_transfer_attempts
  WHERE payout_id = p_payout_id
  ORDER BY attempt_number DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND AND v_latest.status IN ('initiating','pending','unknown') THEN
    RETURN QUERY SELECT v_latest.id, v_latest.reference, v_latest.recipient_code,
      v_latest.amount_kobo, v_latest.currency, v_latest.status;
    RETURN;
  END IF;
  IF FOUND AND v_latest.status = 'success' THEN
    RAISE EXCEPTION 'Payout transfer has already succeeded' USING ERRCODE='23514';
  END IF;

  SELECT coalesce(max(attempt_number),0)+1 INTO v_attempt_no
  FROM public.payout_transfer_attempts
  WHERE payout_id = p_payout_id;
  v_reference := 'nlp_' || replace(p_payout_id::text,'-','') || '_' || v_attempt_no::text;

  INSERT INTO public.payout_transfer_attempts(
    payout_id, attempt_number, reference, recipient_code, amount_kobo,
    currency, status, requested_by
  ) VALUES (
    p_payout_id, v_attempt_no, v_reference, v_recipient_code,
    v_payout.amount_kobo, v_payout.currency, 'initiating', p_actor_user_id
  ) RETURNING id INTO v_attempt_id;

  UPDATE public.payout_requests
  SET transfer_reference = v_reference,
      transfer_status = 'initiating',
      transfer_error = NULL,
      updated_at = now()
  WHERE id = p_payout_id;

  RETURN QUERY SELECT v_attempt_id, v_reference, v_recipient_code,
    v_payout.amount_kobo, v_payout.currency, 'initiating'::text;
END;
$function$;

-- Persist only provider-verified transfer outcomes. Success posts a balanced,
-- idempotent double-entry ledger transaction and closes the payout.
CREATE OR REPLACE FUNCTION public.record_payout_transfer_result(
  p_attempt_id uuid,
  p_provider_status text,
  p_provider_data jsonb,
  p_actor_user_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_attempt public.payout_transfer_attempts;
  v_payout public.payout_requests;
  v_provider_amount bigint;
  v_provider_currency text;
  v_provider_reference text;
  v_transfer_code text;
  v_txn_id uuid;
  v_payable_account text;
  v_reason text;
BEGIN
  IF p_provider_status NOT IN ('pending','success','failed','reversed','unknown')
     OR p_provider_data IS NULL THEN
    RAISE EXCEPTION 'Invalid payout transfer result' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_attempt
  FROM public.payout_transfer_attempts
  WHERE id = p_attempt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout transfer attempt not found' USING ERRCODE='P0002'; END IF;

  SELECT * INTO v_payout
  FROM public.payout_requests
  WHERE id = v_attempt.payout_id
  FOR UPDATE;

  IF v_payout.status = 'executed' THEN
    RETURN 'already_executed';
  END IF;

  v_provider_reference := p_provider_data->>'reference';
  v_provider_currency := upper(coalesce(p_provider_data->>'currency',''));
  BEGIN
    v_provider_amount := (p_provider_data->>'amount')::bigint;
  EXCEPTION WHEN OTHERS THEN
    v_provider_amount := NULL;
  END;
  v_transfer_code := nullif(p_provider_data->>'transfer_code','');

  IF v_provider_reference IS DISTINCT FROM v_attempt.reference
     OR v_provider_amount IS DISTINCT FROM v_attempt.amount_kobo
     OR v_provider_currency IS DISTINCT FROM v_attempt.currency THEN
    v_reason := 'Paystack transfer reference, amount or currency did not match the approved payout.';
    UPDATE public.payout_transfer_attempts
    SET status='unknown', provider_response=p_provider_data, failure_reason=v_reason, updated_at=now()
    WHERE id=p_attempt_id;
    UPDATE public.payout_requests
    SET transfer_status='unknown', transfer_error=v_reason, updated_at=now()
    WHERE id=v_payout.id;
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_transfer_mismatch',p_actor_user_id,'payout_request',v_payout.id,'critical',
      jsonb_build_object('attempt_id',p_attempt_id,'expected_reference',v_attempt.reference,
        'provider_reference',v_provider_reference,'expected_amount_kobo',v_attempt.amount_kobo,
        'provider_amount_kobo',v_provider_amount,'expected_currency',v_attempt.currency,
        'provider_currency',v_provider_currency));
    RETURN 'mismatch';
  END IF;

  IF v_attempt.status = 'success' THEN RETURN 'already_executed'; END IF;

  IF p_provider_status = 'success' THEN
    v_payable_account := CASE WHEN v_payout.party_type='landlord' THEN '3000' ELSE '4000' END;
    v_txn_id := gen_random_uuid();

    UPDATE public.payout_transfer_attempts
    SET status='success', transfer_code=coalesce(v_transfer_code,transfer_code),
        provider_response=p_provider_data, failure_reason=NULL, updated_at=now()
    WHERE id=p_attempt_id;

    UPDATE public.payout_requests
    SET status='executed', transfer_status='success',
        transfer_code=coalesce(v_transfer_code,transfer_code),
        executed_at=now(), executed_by=coalesce(p_actor_user_id,reviewed_by),
        transfer_error=NULL, updated_at=now()
    WHERE id=v_payout.id;

    INSERT INTO public.financial_ledger_entries(
      transaction_id,entry_type,source_type,source_id,account_code,
      debit_kobo,credit_kobo,currency,description,effective_at,
      actor_user_id,idempotency_key
    ) VALUES
    (
      v_txn_id,'payout_execution','payout_execution',v_payout.id,v_payable_account,
      v_payout.amount_kobo,0,'NGN','Approved payout executed to verified bank account',now(),
      coalesce(p_actor_user_id,v_payout.reviewed_by),'payout:'||v_payout.id::text||':'||p_attempt_id::text||':debit'
    ),
    (
      v_txn_id,'payout_execution','payout_execution',v_payout.id,'5000',
      0,v_payout.amount_kobo,'NGN','Paystack payout transfer clearing',now(),
      coalesce(p_actor_user_id,v_payout.reviewed_by),'payout:'||v_payout.id::text||':'||p_attempt_id::text||':credit'
    )
    ON CONFLICT (source_type,source_id,idempotency_key)
      WHERE idempotency_key IS NOT NULL DO NOTHING;

    UPDATE public.payout_requests
    SET ledger_transaction_id=v_txn_id
    WHERE id=v_payout.id AND ledger_transaction_id IS NULL;

    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_executed',coalesce(p_actor_user_id,v_payout.reviewed_by),
      'payout_request',v_payout.id,'info',
      jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
        'transfer_code',v_transfer_code,'amount_kobo',v_payout.amount_kobo,
        'ledger_transaction_id',v_txn_id));
    RETURN 'executed';
  END IF;

  UPDATE public.payout_transfer_attempts
  SET status=p_provider_status,
      transfer_code=coalesce(v_transfer_code,transfer_code),
      provider_response=p_provider_data,
      failure_reason=CASE WHEN p_provider_status IN ('failed','reversed')
        THEN coalesce(p_provider_data->>'failure_reason',p_provider_data->>'message',p_provider_status)
        ELSE NULL END,
      updated_at=now()
  WHERE id=p_attempt_id;

  UPDATE public.payout_requests
  SET transfer_status=p_provider_status,
      transfer_code=coalesce(v_transfer_code,transfer_code),
      transfer_error=CASE WHEN p_provider_status IN ('failed','reversed','unknown')
        THEN coalesce(p_provider_data->>'failure_reason',p_provider_data->>'message',p_provider_status)
        ELSE NULL END,
      updated_at=now()
  WHERE id=v_payout.id;

  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
  VALUES('finance.payout_transfer_'||p_provider_status,p_actor_user_id,'payout_request',v_payout.id,
    CASE WHEN p_provider_status IN ('failed','reversed','unknown') THEN 'warning' ELSE 'info' END,
    jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
      'provider_status',p_provider_status,'provider_data',p_provider_data));
  RETURN p_provider_status;
END;
$function$;

-- Extend the existing atomic webhook lease to transfer lifecycle events.
CREATE OR REPLACE FUNCTION public.claim_paystack_webhook(
  p_event_type text,
  p_reference text,
  p_raw_payload jsonb
)
RETURNS TABLE(event_id uuid, claimed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO pg_catalog, public
AS $function$
DECLARE
  v_id uuid;
  v_claimed boolean := false;
BEGIN
  IF p_event_type NOT IN (
    'charge.success','charge.failed',
    'refund.pending','refund.processing','refund.needs-attention','refund.failed','refund.processed',
    'transfer.success','transfer.failed','transfer.reversed'
  ) OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 200
    OR p_raw_payload IS NULL OR octet_length(p_raw_payload::text)>262144 THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack webhook claim';
  END IF;

  INSERT INTO public.webhook_events(
    event_type,reference,raw_payload,signature_valid,processing_result,
    processing_started_at,processing_attempts
  )
  VALUES(p_event_type,p_reference,p_raw_payload,true,'processing',now(),1)
  ON CONFLICT(event_type,reference) DO UPDATE
    SET raw_payload=EXCLUDED.raw_payload,signature_valid=true,
        processing_result='processing',processing_started_at=now(),
        processing_attempts=public.webhook_events.processing_attempts+1,
        processed_at=NULL,last_processing_error=NULL
    WHERE public.webhook_events.processed_at IS NULL
      AND (public.webhook_events.processing_started_at IS NULL
        OR public.webhook_events.processing_started_at<now()-interval '5 minutes')
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    v_claimed := true;
  ELSE
    SELECT w.id INTO v_id FROM public.webhook_events w
    WHERE w.event_type=p_event_type AND w.reference=p_reference;
  END IF;
  RETURN QUERY SELECT v_id,v_claimed;
END;
$function$;

REVOKE ALL ON FUNCTION public.prepare_payout_transfer(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_payout_transfer(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.record_payout_transfer_result(uuid,text,jsonb,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payout_transfer_result(uuid,text,jsonb,uuid) TO service_role;

COMMENT ON TABLE public.payout_transfer_attempts IS
  'Immutable-by-history Paystack transfer attempts for approved payouts; one new reference per definitive retry.';
COMMENT ON COLUMN public.bank_accounts.verification_reference IS
  'Paystack transfer recipient_code created only after account resolution and ownership-name verification.';

COMMIT;
