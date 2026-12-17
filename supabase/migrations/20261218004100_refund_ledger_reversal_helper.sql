-- Resolve and validate the immutable payment journal that a processed refund must reverse.
CREATE OR REPLACE FUNCTION private.resolve_refund_ledger_source(p_refund_id uuid)
RETURNS TABLE(
  original_transaction_id uuid,
  payment_attempt_id uuid,
  booking_id uuid,
  requested_amount bigint,
  provider_amount bigint,
  provider_fee bigint
)
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_refund public.refunds;
  v_payment public.payment_attempts;
  v_allocation public.booking_financial_allocations;
  v_booking public.bookings;
  v_original_transaction uuid;
  v_late_receipt_transaction uuid;
  v_original_count bigint;
  v_provider_amount bigint;
  v_requested_amount bigint;
  v_provider_fee bigint;
  v_fee_amount bigint;
BEGIN
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found' USING ERRCODE='P0002'; END IF;
  IF v_refund.status<>'processed' OR v_refund.provider_status<>'processed' THEN
    RAISE EXCEPTION 'Refund is not provider-processed' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_payment FROM public.payment_attempts WHERE id=v_refund.payment_attempt_id FOR UPDATE;
  IF NOT FOUND OR v_payment.provider_verified_at IS NULL THEN
    RAISE EXCEPTION 'Refund payment is not provider-verified' USING ERRCODE='23514';
  END IF;

  v_provider_amount:=coalesce(
    nullif(v_payment.provider_response->>'total_charged','')::bigint,
    nullif(v_payment.provider_response->>'amount','')::bigint,
    v_payment.amount_kobo
  );
  v_requested_amount:=coalesce(
    nullif(v_payment.provider_response->>'amount','')::bigint,
    nullif(v_payment.provider_response->>'requested_amount','')::bigint,
    v_payment.amount_kobo
  );
  v_provider_fee:=coalesce(nullif(v_payment.provider_response->>'fees','')::bigint,0);

  IF upper(v_payment.currency)<>'NGN' THEN RAISE EXCEPTION 'NGN refunds only'; END IF;
  IF v_refund.amount_kobo<>v_provider_amount OR v_requested_amount<>v_payment.amount_kobo THEN
    RAISE EXCEPTION 'Refund amount does not match verified payment' USING ERRCODE='23514';
  END IF;
  v_fee_amount:=v_refund.amount_kobo-v_requested_amount;
  IF v_fee_amount<0 OR v_fee_amount<>v_provider_fee THEN
    RAISE EXCEPTION 'Provider fee does not reconcile' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_allocation FROM public.booking_financial_allocations WHERE booking_id=v_refund.booking_id;
  IF FOUND THEN
    IF v_allocation.total_kobo<>v_requested_amount THEN
      RAISE EXCEPTION 'Refund amount does not match booking allocation' USING ERRCODE='23514';
    END IF;
    v_original_transaction:=v_allocation.transaction_id;
  ELSE
    SELECT * INTO v_booking FROM public.bookings WHERE id=v_refund.booking_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Refund booking not found' USING ERRCODE='P0002'; END IF;

    IF v_booking.status IN('confirmed','checked_in','occupied','checked_out','completed')
       AND v_payment.reconciliation_status='ok' THEN
      PERFORM public.allocate_booking_finances(v_refund.booking_id);
      SELECT * INTO v_allocation FROM public.booking_financial_allocations WHERE booking_id=v_refund.booking_id;
    END IF;

    IF v_allocation.booking_id IS NOT NULL THEN
      IF v_allocation.total_kobo<>v_requested_amount THEN
        RAISE EXCEPTION 'Refund amount does not match booking allocation' USING ERRCODE='23514';
      END IF;
      v_original_transaction:=v_allocation.transaction_id;
    ELSE
      IF v_payment.reconciliation_status::text NOT IN('late_payment','unit_unavailable')
         OR v_payment.currency<>'NGN' THEN
        RAISE EXCEPTION 'Payment is not eligible for late-payment refund' USING ERRCODE='23514';
      END IF;
      IF EXISTS(
        SELECT 1 FROM public.financial_ledger_entries
        WHERE booking_id=v_refund.booking_id AND source_type<>'late_payment_receipt'
      ) THEN
        RAISE EXCEPTION 'Manual reconciliation required' USING ERRCODE='23514';
      END IF;

      SELECT count(*),(array_agg(transaction_id))[1]
      INTO v_original_count,v_late_receipt_transaction
      FROM public.financial_ledger_entries
      WHERE source_type='late_payment_receipt' AND source_id=v_payment.id;

      IF v_original_count=0 THEN
        v_late_receipt_transaction:=gen_random_uuid();
        INSERT INTO public.financial_ledger_entries(
          transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
          account_code,debit_kobo,credit_kobo,currency,description,actor_user_id,idempotency_key
        ) VALUES
        (v_late_receipt_transaction,'payment_received','late_payment_receipt',v_payment.id,
          v_refund.booking_id,v_payment.id,'1000',v_requested_amount,0,'NGN',
          'Late Paystack payment received pending refund reconciliation',NULL,
          'late-payment-receipt:'||v_payment.id::text||':clearing'),
        (v_late_receipt_transaction,'refund_liability','late_payment_receipt',v_payment.id,
          v_refund.booking_id,v_payment.id,'6000',0,v_requested_amount,'NGN',
          'Late Paystack payment held as refund liability',NULL,
          'late-payment-receipt:'||v_payment.id::text||':liability');
      ELSIF v_original_count<>2 THEN
        RAISE EXCEPTION 'Late-payment journal is incomplete' USING ERRCODE='23514';
      END IF;
      v_original_transaction:=v_late_receipt_transaction;
    END IF;
  END IF;

  RETURN QUERY SELECT v_original_transaction,v_payment.id,v_refund.booking_id,
    v_requested_amount,v_provider_amount,v_provider_fee;
END;
$function$;

REVOKE ALL ON FUNCTION private.resolve_refund_ledger_source(uuid)
  FROM PUBLIC,anon,authenticated,service_role;

-- Reverse every immutable booking allocation exactly once after provider confirmation.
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
  v_fee_entry_count bigint;
  v_fee_amount bigint;
BEGIN
  SELECT * INTO v_source FROM private.resolve_refund_ledger_source(p_refund_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund source unavailable' USING ERRCODE='23514'; END IF;
  v_fee_amount:=v_source.provider_amount-v_source.requested_amount;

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
    SELECT count(*) INTO v_fee_entry_count FROM public.financial_ledger_entries
    WHERE source_type='refund_fee_expense' AND source_id=p_refund_id;
    IF v_existing_count<>v_original_count
       OR v_fee_entry_count<>CASE WHEN v_fee_amount>0 THEN 2 ELSE 0 END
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

  IF v_fee_amount>0 THEN
    INSERT INTO public.financial_ledger_entries(
      transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
      account_code,debit_kobo,credit_kobo,currency,description,effective_at,actor_user_id,idempotency_key
    ) VALUES
    (v_reversal_transaction,'adjustment','refund_fee_expense',p_refund_id,v_source.booking_id,
      v_source.payment_attempt_id,'6100',v_fee_amount,0,'NGN',
      'Non-refundable Paystack processing fee on full refund',now(),NULL,
      'refund:'||p_refund_id::text||':paystack-fee-expense'),
    (v_reversal_transaction,'adjustment','refund_fee_expense',p_refund_id,v_source.booking_id,
      v_source.payment_attempt_id,'1000',0,v_fee_amount,'NGN',
      'Paystack processing fee settlement on full refund',now(),NULL,
      'refund:'||p_refund_id::text||':paystack-fee-clearing')
    ON CONFLICT(source_type,source_id,idempotency_key)
      WHERE idempotency_key IS NOT NULL DO NOTHING;
  END IF;

  SELECT count(*),coalesce(sum(debit_kobo),0),coalesce(sum(credit_kobo),0)
  INTO v_reversal_count,v_reversal_debits,v_reversal_credits
  FROM public.financial_ledger_entries
  WHERE source_type='refund_reversal' AND source_id=p_refund_id;
  SELECT count(*) INTO v_fee_entry_count FROM public.financial_ledger_entries
  WHERE source_type='refund_fee_expense' AND source_id=p_refund_id;
  IF v_reversal_count<>v_original_count OR v_fee_entry_count<>CASE WHEN v_fee_amount>0 THEN 2 ELSE 0 END THEN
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
