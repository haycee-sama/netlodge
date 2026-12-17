-- Record Paystack fees as a separate immutable expense journal when a charge is verified.
BEGIN;

CREATE OR REPLACE FUNCTION private.record_paystack_fee_expense(p_payment_attempt_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE
  v_payment public.payment_attempts;
  v_fee_raw text;
  v_fee bigint;
  v_transaction_id uuid;
  v_existing_count bigint;
  v_transaction_count bigint;
  v_debits bigint;
  v_credits bigint;
  v_expense_lines bigint;
  v_clearing_lines bigint;
BEGIN
  SELECT * INTO v_payment
  FROM public.payment_attempts
  WHERE id=p_payment_attempt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found' USING ERRCODE='P0002'; END IF;
  IF v_payment.status::text<>'success' OR v_payment.provider_verified_at IS NULL THEN
    RETURN NULL;
  END IF;
  IF upper(v_payment.currency)<>'NGN' THEN
    RAISE EXCEPTION 'Paystack fee journal supports NGN only' USING ERRCODE='23514';
  END IF;

  v_fee_raw:=coalesce(v_payment.provider_response->>'fees','0');
  IF v_fee_raw !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Verified Paystack fee is invalid' USING ERRCODE='22023';
  END IF;
  v_fee:=v_fee_raw::bigint;
  IF v_fee>v_payment.amount_kobo THEN
    RAISE EXCEPTION 'Verified Paystack fee exceeds captured amount' USING ERRCODE='23514';
  END IF;

  SELECT count(*),count(distinct transaction_id),(array_agg(transaction_id))[1],
    coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0),
    count(*) FILTER(WHERE account_code='6100' AND debit_kobo=v_fee AND credit_kobo=0),
    count(*) FILTER(WHERE account_code='1000' AND debit_kobo=0 AND credit_kobo=v_fee)
  INTO v_existing_count,v_transaction_count,v_transaction_id,v_debits,v_credits,
    v_expense_lines,v_clearing_lines
  FROM public.financial_ledger_entries
  WHERE source_type='paystack_fee_expense' AND source_id=p_payment_attempt_id;

  IF v_existing_count=0 AND EXISTS(
    SELECT 1 FROM public.refunds r
    JOIN public.financial_ledger_entries legacy_fee
      ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
    WHERE r.payment_attempt_id=p_payment_attempt_id
  ) THEN
    RETURN NULL;
  END IF;

  IF v_fee=0 THEN
    IF v_existing_count>0 THEN RAISE EXCEPTION 'Unexpected Paystack fee journal for zero-fee payment' USING ERRCODE='23514'; END IF;
    RETURN NULL;
  END IF;

  IF NOT EXISTS(
    SELECT 1 FROM public.financial_accounts
    WHERE code='6100' AND type='expense'::public.account_type
  ) THEN
    RAISE EXCEPTION 'Paystack fee expense account is unavailable' USING ERRCODE='23514';
  END IF;
  IF v_existing_count>0 AND v_transaction_count<>1 THEN
    RAISE EXCEPTION 'Paystack fee journal spans multiple transactions' USING ERRCODE='23514';
  END IF;
  IF v_transaction_id IS NULL THEN v_transaction_id:=gen_random_uuid(); END IF;

  INSERT INTO public.financial_ledger_entries(
    transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
    account_code,debit_kobo,credit_kobo,currency,description,effective_at,
    actor_user_id,idempotency_key
  ) VALUES
  (v_transaction_id,'adjustment','paystack_fee_expense',p_payment_attempt_id,
    v_payment.booking_id,p_payment_attempt_id,'6100',v_fee,0,'NGN',
    'Paystack processing fee absorbed by NetLodge',now(),NULL,
    'paystack-fee:'||p_payment_attempt_id::text||':expense'),
  (v_transaction_id,'adjustment','paystack_fee_expense',p_payment_attempt_id,
    v_payment.booking_id,p_payment_attempt_id,'1000',0,v_fee,'NGN',
    'Paystack processing fee deducted from settlement',now(),NULL,
    'paystack-fee:'||p_payment_attempt_id::text||':clearing')
  ON CONFLICT(source_type,source_id,idempotency_key)
    WHERE idempotency_key IS NOT NULL DO NOTHING;

  SELECT count(*),count(distinct transaction_id),(array_agg(transaction_id))[1],
    coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0),
    count(*) FILTER(WHERE account_code='6100' AND debit_kobo=v_fee AND credit_kobo=0),
    count(*) FILTER(WHERE account_code='1000' AND debit_kobo=0 AND credit_kobo=v_fee)
  INTO v_existing_count,v_transaction_count,v_transaction_id,v_debits,v_credits,
    v_expense_lines,v_clearing_lines
  FROM public.financial_ledger_entries
  WHERE source_type='paystack_fee_expense' AND source_id=p_payment_attempt_id;

  IF v_existing_count<>2 OR v_transaction_count<>1 OR v_debits<>v_fee OR v_credits<>v_fee
     OR v_expense_lines<>1 OR v_clearing_lines<>1 THEN
    RAISE EXCEPTION 'Paystack fee journal is incomplete or unbalanced' USING ERRCODE='23514';
  END IF;
  RETURN v_transaction_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.record_paystack_fee_expense(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.record_paystack_fee_expense_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
BEGIN
  IF NEW.status::text='success' AND NEW.provider_verified_at IS NOT NULL THEN
    PERFORM private.record_paystack_fee_expense(NEW.id);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.record_paystack_fee_expense_trigger()
  FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS payment_attempts_record_paystack_fee_expense ON public.payment_attempts;
CREATE TRIGGER payment_attempts_record_paystack_fee_expense
AFTER INSERT OR UPDATE OF status,provider_response,provider_verified_at
ON public.payment_attempts
FOR EACH ROW
WHEN (NEW.status='success' AND NEW.provider_verified_at IS NOT NULL)
EXECUTE FUNCTION private.record_paystack_fee_expense_trigger();

-- Backfill verified historical charges; the helper is idempotent and validates existing journals.
DO $backfill$
DECLARE v_attempt record;
BEGIN
  FOR v_attempt IN
    SELECT id FROM public.payment_attempts
    WHERE status='success' AND provider_verified_at IS NOT NULL
      AND coalesce(nullif(provider_response->>'fees','')::bigint,0)>0
  LOOP
    PERFORM private.record_paystack_fee_expense(v_attempt.id);
  END LOOP;
END;
$backfill$;

DO $assert$
BEGIN
  IF has_function_privilege('anon','private.record_paystack_fee_expense(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','private.record_paystack_fee_expense(uuid)','EXECUTE')
     OR has_function_privilege('service_role','private.record_paystack_fee_expense(uuid)','EXECUTE')
     OR has_function_privilege('anon','private.record_paystack_fee_expense_trigger()','EXECUTE')
     OR has_function_privilege('authenticated','private.record_paystack_fee_expense_trigger()','EXECUTE')
     OR has_function_privilege('service_role','private.record_paystack_fee_expense_trigger()','EXECUTE') THEN
    RAISE EXCEPTION 'Paystack fee accounting helpers must remain trigger/private only';
  END IF;
END;
$assert$;

COMMIT;
