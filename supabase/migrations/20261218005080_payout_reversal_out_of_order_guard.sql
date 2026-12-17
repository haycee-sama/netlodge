-- Paystack may reverse a transfer after a successful execution. Re-open the
-- approved payout reservation and post an immutable reversing ledger pair.
BEGIN;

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
  v_original_debit uuid;
  v_original_credit uuid;
  v_attempt_execution_txn uuid;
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
    SET transfer_status=CASE WHEN status='executed' THEN transfer_status ELSE 'unknown' END,
        transfer_error=v_reason, updated_at=now()
    WHERE id=v_payout.id;
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_transfer_mismatch',p_actor_user_id,'payout_request',v_payout.id,'critical',
      jsonb_build_object('attempt_id',p_attempt_id,'expected_reference',v_attempt.reference,
        'provider_reference',v_provider_reference,'expected_amount_kobo',v_attempt.amount_kobo,
        'provider_amount_kobo',v_provider_amount,'expected_currency',v_attempt.currency,
        'provider_currency',v_provider_currency));
    RETURN 'mismatch';
  END IF;

  IF v_attempt.status='reversed' THEN
    IF p_provider_status='reversed' THEN
      RETURN 'already_reversed';
    END IF;
    -- A terminal reversal cannot be overwritten by a delayed success/failure
    -- event for the same attempt.
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_transfer_stale_event',p_actor_user_id,'payout_request',v_payout.id,'warning',
      jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
        'stored_status','reversed','ignored_provider_status',p_provider_status));
    RETURN 'stale_event_ignored';
  END IF;

  -- A reversal webhook can arrive before the earlier success webhook has
  -- committed its local state. The handler has independently verified the
  -- current provider status and exact reference/amount/currency. If this is
  -- still the payout's latest attempt and the payout has not been executed,
  -- persist the terminal reversal without inventing a payout journal entry.
  -- A later success event will then be rejected by the terminal-state guard.
  -- A definitive provider failure is terminal for this attempt. A later
  -- reversal event for that failed reference must not turn it into a reversal
  -- or interfere with a newer successful retry.
  IF p_provider_status='reversed' AND v_attempt.status='failed' THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_transfer_stale_event',p_actor_user_id,'payout_request',v_payout.id,'warning',
      jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
        'stored_status','failed','ignored_provider_status','reversed'));
    RETURN 'stale_reversal_ignored';
  END IF;

  -- Reversal-before-local-success is valid only while the provider outcome
  -- is still initiating, pending or unknown; failed is handled as terminal above.
  IF p_provider_status='reversed' AND v_attempt.status IN ('initiating','pending','unknown') THEN
    IF v_payout.status='approved'
       AND v_payout.transfer_reference IS NOT DISTINCT FROM v_attempt.reference THEN
      UPDATE public.payout_transfer_attempts
      SET status='reversed',
          transfer_code=coalesce(v_transfer_code,transfer_code),
          provider_response=p_provider_data,
          failure_reason='Paystack reversed the transfer before local success was recorded',
          updated_at=now()
      WHERE id=p_attempt_id;

      UPDATE public.payout_requests
      SET transfer_status='reversed',
          transfer_error='Paystack reversed the transfer before local success was recorded. The payout remains approved and reserved for a new attempt.',
          transfer_code=coalesce(v_transfer_code,transfer_code),
          updated_at=now()
      WHERE id=v_payout.id AND status='approved';

      INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
      VALUES('finance.payout_transfer_reversed',p_actor_user_id,'payout_request',v_payout.id,'warning',
        jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
          'outcome','reversed_before_local_success'));
      RETURN 'reversed_before_local_success';
    END IF;
    RETURN 'stale_reversal_ignored';
  END IF;
  IF v_payout.status='executed' AND p_provider_status<>'reversed' THEN
    RETURN 'already_executed';
  END IF;

  -- A later Paystack reversal must reverse the original payout journal entry
  -- and restore the approved reservation; it must never erase or mutate ledger
  -- history. A subsequent attempt gets a new provider reference.
  IF p_provider_status='reversed' AND v_payout.status='executed' THEN
    v_payable_account := CASE WHEN v_payout.party_type='landlord' THEN '3000' ELSE '4000' END;
    -- Resolve the original journal by this exact transfer attempt, then ensure
    -- it is still the payout's current execution. This prevents a delayed
    -- reversal for an older transfer from undoing a later successful retry.
    SELECT transaction_id INTO v_attempt_execution_txn
    FROM public.financial_ledger_entries
    WHERE source_type='payout_execution'
      AND source_id=v_payout.id
      AND idempotency_key='payout:'||v_payout.id::text||':'||p_attempt_id::text||':debit'
    LIMIT 1;
    IF v_attempt_execution_txn IS NULL
       OR v_attempt_execution_txn IS DISTINCT FROM v_payout.ledger_transaction_id THEN
      RETURN 'stale_reversal_ignored';
    END IF;
    SELECT id INTO v_original_debit
    FROM public.financial_ledger_entries
    WHERE transaction_id=v_attempt_execution_txn
      AND account_code=v_payable_account AND debit_kobo=v_payout.amount_kobo
      AND reversal_of_id IS NULL
    ORDER BY created_at DESC LIMIT 1;
    SELECT id INTO v_original_credit
    FROM public.financial_ledger_entries
    WHERE transaction_id=v_attempt_execution_txn
      AND account_code='5000' AND credit_kobo=v_payout.amount_kobo
      AND reversal_of_id IS NULL
    ORDER BY created_at DESC LIMIT 1;
    IF v_original_debit IS NULL OR v_original_credit IS NULL THEN
      RAISE EXCEPTION 'Original payout ledger transaction is incomplete; reversal held for reconciliation'
        USING ERRCODE='23514';
    END IF;

    v_txn_id := gen_random_uuid();
    INSERT INTO public.financial_ledger_entries(
      transaction_id,entry_type,source_type,source_id,account_code,
      debit_kobo,credit_kobo,currency,description,effective_at,
      actor_user_id,idempotency_key,reversal_of_id
    ) VALUES
    (
      v_txn_id,'reversal','payout_execution_reversal',v_payout.id,'5000',
      v_payout.amount_kobo,0,'NGN','Paystack reversed payout transfer',now(),
      coalesce(p_actor_user_id,v_payout.reviewed_by),
      'payout:'||v_payout.id::text||':'||p_attempt_id::text||':reversal:debit',
      v_original_credit
    ),
    (
      v_txn_id,'reversal','payout_execution_reversal',v_payout.id,v_payable_account,
      0,v_payout.amount_kobo,'NGN','Restore payable after Paystack transfer reversal',now(),
      coalesce(p_actor_user_id,v_payout.reviewed_by),
      'payout:'||v_payout.id::text||':'||p_attempt_id::text||':reversal:credit',
      v_original_debit
    )
    ON CONFLICT (source_type,source_id,idempotency_key)
      WHERE idempotency_key IS NOT NULL DO NOTHING;

    UPDATE public.payout_transfer_attempts
    SET status='reversed',transfer_code=coalesce(v_transfer_code,transfer_code),
        provider_response=p_provider_data,failure_reason='Paystack reversed the completed transfer',updated_at=now()
    WHERE id=p_attempt_id;

    UPDATE public.payout_requests
    SET status='approved',transfer_status='reversed',
        transfer_code=coalesce(v_transfer_code,transfer_code),
        transfer_error='Paystack reversed the completed transfer. The payout remains approved and reserved for a new attempt.',
        executed_at=NULL,executed_by=NULL,ledger_transaction_id=v_txn_id,updated_at=now()
    WHERE id=v_payout.id;

    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('finance.payout_transfer_reversed',p_actor_user_id,'payout_request',v_payout.id,'critical',
      jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
        'reversal_ledger_transaction_id',v_txn_id,'original_ledger_transaction_id',v_payout.ledger_transaction_id));
    RETURN 'reversed';
  END IF;

  IF v_attempt.status='success' THEN RETURN 'already_executed'; END IF;

  IF p_provider_status='success' THEN
    v_payable_account := CASE WHEN v_payout.party_type='landlord' THEN '3000' ELSE '4000' END;
    v_txn_id := gen_random_uuid();

    UPDATE public.payout_transfer_attempts
    SET status='success',transfer_code=coalesce(v_transfer_code,transfer_code),
        provider_response=p_provider_data,failure_reason=NULL,updated_at=now()
    WHERE id=p_attempt_id;

    UPDATE public.payout_requests
    SET status='executed',transfer_status='success',
        transfer_code=coalesce(v_transfer_code,transfer_code),
        executed_at=now(),executed_by=coalesce(p_actor_user_id,reviewed_by),
        transfer_error=NULL,ledger_transaction_id=v_txn_id,updated_at=now()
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
    (CASE WHEN p_provider_status IN ('failed','reversed','unknown') THEN 'warning' ELSE 'info' END)::public.audit_severity,
    jsonb_build_object('attempt_id',p_attempt_id,'reference',v_attempt.reference,
      'provider_status',p_provider_status,'provider_data',p_provider_data));
  RETURN p_provider_status;
END;
$function$;


DO $assert$
BEGIN
  IF pg_get_functiondef('public.record_payout_transfer_result(uuid,text,jsonb,uuid)'::regprocedure)
       NOT ILIKE '%reversed_before_local_success%' THEN
    RAISE EXCEPTION 'Payout reversal-before-success race guard is missing';
  END IF;
  IF pg_get_functiondef('public.record_payout_transfer_result(uuid,text,jsonb,uuid)'::regprocedure)
       NOT ILIKE '%stale_event_ignored%' THEN
    RAISE EXCEPTION 'Terminal payout reversal state must reject delayed provider events';
  END IF;
  IF pg_get_functiondef('public.record_payout_transfer_result(uuid,text,jsonb,uuid)'::regprocedure)
       NOT ILIKE '%::public.audit_severity%' THEN
    RAISE EXCEPTION 'Payout transfer audit severity must be cast to its enum type';
  END IF;
  IF pg_get_functiondef('public.record_payout_transfer_result(uuid,text,jsonb,uuid)'::regprocedure)
       NOT ILIKE '%v_attempt.status IN (''initiating'', ''pending'', ''unknown'')%' THEN
    RAISE EXCEPTION 'Only unresolved transfer attempts may accept reversal-before-success events';
  END IF;
  IF has_function_privilege('authenticated','public.record_payout_transfer_result(uuid,text,jsonb,uuid)','EXECUTE')
     OR has_function_privilege('anon','public.record_payout_transfer_result(uuid,text,jsonb,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Payout transfer result RPC must remain service-role-only';
  END IF;
END;
$assert$;

COMMIT;
