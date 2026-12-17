BEGIN;

CREATE OR REPLACE FUNCTION public.get_user_balance(
  p_user_id uuid,
  p_party_type public.payout_party_type
)
RETURNS TABLE(
  gross_allocated_kobo bigint,
  pending_payout_kobo bigint,
  approved_payout_kobo bigint,
  paid_kobo bigint,
  available_kobo bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_actor uuid;
BEGIN
  -- The service role is a trusted server-side caller and is used by
  -- reconciliation/transfer workers. Browser-authenticated callers remain
  -- strictly self-scoped unless they hold the finance read-all permission.
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    v_actor := public.self_profile_id();
    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_user_id <> v_actor
       AND NOT public.has_permission(v_actor, 'admin.finance.read_all') THEN
      RAISE EXCEPTION 'Not authorized to view this user''s balance';
    END IF;
  END IF;

  RETURN QUERY
  SELECT b.gross_allocated_kobo, b.pending_payout_kobo, b.approved_payout_kobo,
         b.paid_kobo, b.available_kobo
  FROM private.get_user_balance_system(p_user_id,p_party_type) b;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_user_balance(uuid,public.payout_party_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_balance(uuid,public.payout_party_type) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION public.prepare_payout_transfer(p_payout_id uuid, p_actor_user_id uuid)
 RETURNS TABLE(attempt_id uuid, transfer_reference text, recipient_code text, amount_kobo bigint, currency text, attempt_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_payout public.payout_requests;
  v_recipient_code text;
  v_bank_id uuid;
  v_latest public.payout_transfer_attempts;
  v_attempt_no integer;
  v_reference text;
  v_attempt_id uuid;
  v_available bigint;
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

  -- Recheck the aggregate payable balance immediately before any provider
  -- transfer. Approved refunds reserve the affected landlord/referrer share;
  -- processed refunds reduce the net payable through immutable reversal rows.
  SELECT b.available_kobo INTO v_available
  FROM private.get_user_balance_system(v_payout.request_user_id,v_payout.party_type) b;
  IF coalesce(v_available,0) < 0 THEN
    RAISE EXCEPTION 'Payout obligations exceed the remaining payable balance; finance reconciliation is required'
      USING ERRCODE='23514';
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


DO $assert$
BEGIN
  IF has_function_privilege('anon','private.post_refund_ledger_reversal(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','private.post_refund_ledger_reversal(uuid)','EXECUTE')
     OR has_function_privilege('service_role','private.post_refund_ledger_reversal(uuid)','EXECUTE')
     OR has_function_privilege('anon','private.get_user_balance_system(uuid,public.payout_party_type)','EXECUTE')
     OR has_function_privilege('authenticated','private.get_user_balance_system(uuid,public.payout_party_type)','EXECUTE')
     OR has_function_privilege('service_role','private.get_user_balance_system(uuid,public.payout_party_type)','EXECUTE') THEN
    RAISE EXCEPTION 'Private financial helpers must not be executable by API roles';
  END IF;
  IF position('private.post_refund_ledger_reversal' IN pg_get_functiondef('public.record_paystack_refund_submission(uuid,text,text,text,jsonb)'::regprocedure)) = 0
     OR position('private.post_refund_ledger_reversal' IN pg_get_functiondef('public.record_paystack_refund_webhook(uuid,text,text,text,bigint,text,jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Both refund settlement paths must post ledger reversals';
  END IF;
  IF position('private.get_user_balance_system' IN pg_get_functiondef('public.get_user_balance(uuid,public.payout_party_type)'::regprocedure)) = 0
     OR position('private.get_user_balance_system' IN pg_get_functiondef('public.prepare_payout_transfer(uuid,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Payout balances must include refund reserves and posted reversals';
  END IF;
END;
$assert$;

COMMIT;
