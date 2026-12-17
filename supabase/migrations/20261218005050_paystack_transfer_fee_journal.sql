BEGIN;

CREATE OR REPLACE FUNCTION private.record_paystack_transfer_fee_expense(p_attempt_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_attempt public.payout_transfer_attempts;
  v_fee_raw text;
  v_fee bigint;
  v_transaction_id uuid;
  v_existing_count bigint;
  v_debits bigint;
  v_credits bigint;
BEGIN
  SELECT * INTO v_attempt FROM public.payout_transfer_attempts
  WHERE id=p_attempt_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payout transfer attempt not found' USING ERRCODE='P0002'; END IF;
  IF v_attempt.status NOT IN('success','failed','reversed') THEN RETURN NULL; END IF;
  IF NOT (coalesce(v_attempt.provider_response,'{}'::jsonb) ? 'id')
     AND nullif(v_attempt.provider_response->>'transfer_code','') IS NULL THEN
    RETURN NULL;
  END IF;

  v_fee_raw:=v_attempt.provider_response->>'fee_charged';
  IF v_fee_raw IS NULL OR v_fee_raw !~ '^[0-9]+$' THEN RETURN NULL; END IF;
  v_fee:=v_fee_raw::bigint;
  IF upper(v_attempt.currency)<>'NGN' OR v_fee>v_attempt.amount_kobo THEN RETURN NULL; END IF;

  SELECT count(*),(array_agg(transaction_id))[1],
    coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_existing_count,v_transaction_id,v_debits,v_credits
  FROM public.financial_ledger_entries
  WHERE source_type='paystack_transfer_fee_expense' AND source_id=p_attempt_id;

  -- A later provider status may report a different net fee (for example after
  -- a reversal). Preserve the immutable journal and let reconciliation flag it.
  IF v_existing_count>0 OR v_fee=0 THEN RETURN v_transaction_id; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.financial_accounts
    WHERE code='6100' AND type='expense'::public.account_type
  ) THEN RETURN NULL; END IF;

  v_transaction_id:=gen_random_uuid();
  INSERT INTO public.financial_ledger_entries(
    transaction_id,entry_type,source_type,source_id,payment_attempt_id,
    account_code,debit_kobo,credit_kobo,currency,description,effective_at,
    actor_user_id,idempotency_key
  ) VALUES
  (v_transaction_id,'adjustment','paystack_transfer_fee_expense',p_attempt_id,NULL,
    '6100',v_fee,0,'NGN','Paystack transfer fee absorbed by NetLodge',now(),
    v_attempt.requested_by,'paystack-transfer-fee:'||p_attempt_id::text||':expense'),
  (v_transaction_id,'adjustment','paystack_transfer_fee_expense',p_attempt_id,NULL,
    '1000',0,v_fee,'NGN','Paystack transfer fee deducted from balance',now(),
    v_attempt.requested_by,'paystack-transfer-fee:'||p_attempt_id::text||':clearing')
  ON CONFLICT(source_type,source_id,idempotency_key)
    WHERE idempotency_key IS NOT NULL DO NOTHING;

  SELECT count(*),coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_existing_count,v_debits,v_credits
  FROM public.financial_ledger_entries
  WHERE source_type='paystack_transfer_fee_expense' AND source_id=p_attempt_id;
  IF v_existing_count<>2 OR v_debits<>v_fee OR v_credits<>v_fee THEN
    RAISE EXCEPTION 'Paystack transfer fee journal is incomplete' USING ERRCODE='23514';
  END IF;
  RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.record_paystack_transfer_fee_expense(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.record_paystack_transfer_fee_expense_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
BEGIN
  IF NEW.status IN('success','failed','reversed') THEN
    PERFORM private.record_paystack_transfer_fee_expense(NEW.id);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.record_paystack_transfer_fee_expense_trigger()
  FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS payout_transfer_attempts_record_paystack_fee_expense ON public.payout_transfer_attempts;
CREATE TRIGGER payout_transfer_attempts_record_paystack_fee_expense
AFTER INSERT OR UPDATE OF status,provider_response
ON public.payout_transfer_attempts
FOR EACH ROW
WHEN (NEW.status IN('success','failed','reversed'))
EXECUTE FUNCTION private.record_paystack_transfer_fee_expense_trigger();

-- Backfill provider-reported fees from terminal transfers; immutable and idempotent.
DO $backfill$
DECLARE v_attempt record;
BEGIN
  FOR v_attempt IN
    SELECT id FROM public.payout_transfer_attempts
    WHERE status IN('success','failed','reversed')
      AND (provider_response ? 'id' OR nullif(provider_response->>'transfer_code','') IS NOT NULL)
      AND coalesce(provider_response->>'fee_charged','') ~ '^[0-9]+$'
      AND (provider_response->>'fee_charged')::bigint>0
  LOOP
    PERFORM private.record_paystack_transfer_fee_expense(v_attempt.id);
  END LOOP;
END;
$backfill$;

COMMIT;
