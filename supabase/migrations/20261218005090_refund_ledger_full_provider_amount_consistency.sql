BEGIN;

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

  -- Paystack's `amount` is the amount requested from the customer-side
  -- transaction response; `total_charged` is the full provider-captured
  -- amount including the processing fee. Keep both values distinct.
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
  IF v_refund.amount_kobo<>v_provider_amount
     OR v_provider_amount<v_requested_amount
     OR v_provider_amount-v_requested_amount<>v_provider_fee
     OR v_requested_amount<>v_payment.amount_kobo THEN
    RAISE EXCEPTION 'Refund amount does not match the full verified provider charge, booking amount and processing fee'
      USING ERRCODE='23514';
  END IF;
  IF v_provider_fee<0 OR v_provider_fee>v_requested_amount THEN
    RAISE EXCEPTION 'Verified provider fee is invalid' USING ERRCODE='23514';
  END IF;
  PERFORM private.record_paystack_fee_expense(v_payment.id);

  SELECT * INTO v_allocation
  FROM public.booking_financial_allocations AS bfa
  WHERE bfa.booking_id=v_refund.booking_id;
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
      SELECT * INTO v_allocation
      FROM public.booking_financial_allocations AS bfa
      WHERE bfa.booking_id=v_refund.booking_id;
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
        SELECT 1 FROM public.financial_ledger_entries AS fle
        WHERE fle.booking_id=v_refund.booking_id AND fle.source_type<>'late_payment_receipt'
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


DO $assert$
BEGIN
  IF pg_get_functiondef('private.resolve_refund_ledger_source(uuid)'::regprocedure)
       NOT ILIKE '%provider_response->>''total_charged''%' THEN
    RAISE EXCEPTION 'Refund ledger source must use the full provider-captured amount';
  END IF;
  IF pg_get_functiondef('private.resolve_refund_ledger_source(uuid)'::regprocedure)
       NOT ILIKE '%v_provider_amount-v_requested_amount<>v_provider_fee%' THEN
    RAISE EXCEPTION 'Refund ledger source must reconcile the processing fee separately';
  END IF;
  IF has_function_privilege('anon','private.resolve_refund_ledger_source(uuid)','EXECUTE')
     OR has_function_privilege('authenticated','private.resolve_refund_ledger_source(uuid)','EXECUTE')
     OR has_function_privilege('service_role','private.resolve_refund_ledger_source(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Private refund ledger resolver must remain non-executable by API roles';
  END IF;
  IF pg_get_functiondef('private.resolve_refund_ledger_source(uuid)'::regprocedure)
       ILIKE '%WHERE booking_id=v_refund.booking_id%' THEN
    RAISE EXCEPTION 'Refund ledger resolver must qualify booking_id column references';
  END IF;
END;
$assert$;

COMMIT;
