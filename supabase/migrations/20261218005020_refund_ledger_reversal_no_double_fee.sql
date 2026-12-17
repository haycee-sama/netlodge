BEGIN;

CREATE OR REPLACE FUNCTION private.post_refund_ledger_reversal(p_refund_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_source record;
  v_original_count bigint;
  v_original_debits numeric;
  v_original_credits numeric;
  v_existing_count bigint;
  v_existing_transaction uuid;
  v_reversal_transaction uuid:=gen_random_uuid();
  v_reversal_count bigint;
  v_reversal_debits numeric;
  v_reversal_credits numeric;
BEGIN
  SELECT * INTO v_source FROM private.resolve_refund_ledger_source(p_refund_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund source unavailable' USING ERRCODE='23514'; END IF;

  SELECT count(*),coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_original_count,v_original_debits,v_original_credits
  FROM public.financial_ledger_entries
  WHERE transaction_id=v_source.original_transaction_id AND reversal_of_id IS NULL;
  IF v_original_count=0 OR v_original_debits<>v_original_credits THEN
    RAISE EXCEPTION 'Original ledger invalid' USING ERRCODE='23514';
  END IF;

  SELECT count(*),(array_agg(transaction_id))[1]
  INTO v_existing_count,v_existing_transaction
  FROM public.financial_ledger_entries
  WHERE source_type='refund_reversal' AND source_id=p_refund_id;
  IF v_existing_count>0 THEN
    IF v_existing_count<>v_original_count
       OR EXISTS(
         SELECT 1 FROM public.financial_ledger_entries
         WHERE transaction_id=v_existing_transaction
         GROUP BY transaction_id HAVING sum(debit_kobo)<>sum(credit_kobo)
       ) THEN
      RAISE EXCEPTION 'Existing refund journal invalid' USING ERRCODE='23514';
    END IF;
    RETURN v_existing_transaction;
  END IF;

  IF EXISTS(
    SELECT 1 FROM public.financial_ledger_entries original
    JOIN public.financial_ledger_entries reversal ON reversal.reversal_of_id=original.id
    WHERE original.transaction_id=v_source.original_transaction_id AND original.reversal_of_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Allocation was already reversed' USING ERRCODE='23514';
  END IF;

  INSERT INTO public.financial_ledger_entries(
    transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
    account_code,debit_kobo,credit_kobo,currency,description,effective_at,
    actor_user_id,idempotency_key,reversal_of_id
  )
  SELECT v_reversal_transaction,'reversal','refund_reversal',p_refund_id,
    original.booking_id,original.payment_attempt_id,original.account_code,
    original.credit_kobo,original.debit_kobo,original.currency,
    'Refund reversal: '||coalesce(original.description,'booking allocation'),
    now(),NULL,'refund:'||p_refund_id::text||':reverse:'||original.id::text,original.id
  FROM public.financial_ledger_entries original
  WHERE original.transaction_id=v_source.original_transaction_id AND original.reversal_of_id IS NULL
  ORDER BY original.id
  ON CONFLICT(source_type,source_id,idempotency_key)
    WHERE idempotency_key IS NOT NULL DO NOTHING;

  SELECT count(*),coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_reversal_count,v_reversal_debits,v_reversal_credits
  FROM public.financial_ledger_entries
  WHERE source_type='refund_reversal' AND source_id=p_refund_id;
  IF v_reversal_count<>v_original_count THEN
    RAISE EXCEPTION 'Refund journal incomplete' USING ERRCODE='23514';
  END IF;

  SELECT coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_reversal_debits,v_reversal_credits
  FROM public.financial_ledger_entries WHERE transaction_id=v_reversal_transaction;
  IF v_reversal_debits<>v_reversal_credits THEN
    RAISE EXCEPTION 'Refund journal unbalanced' USING ERRCODE='23514';
  END IF;
  RETURN v_reversal_transaction;
END;
$function$;

REVOKE ALL ON FUNCTION private.post_refund_ledger_reversal(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
