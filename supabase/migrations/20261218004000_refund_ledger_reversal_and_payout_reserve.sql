-- Refunds must reverse the immutable booking allocation and reserve related payables.
BEGIN;

INSERT INTO public.financial_accounts(code,name,type,description)
VALUES ('6100','Paystack Processing Fee Expense','expense'::public.account_type,
  'Non-refundable Paystack transaction fees absorbed when a full refund is processed')
ON CONFLICT (code) DO NOTHING;

DO $account_assert$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_accounts
    WHERE code='6100' AND type='expense'::public.account_type
  ) THEN
    RAISE EXCEPTION 'Paystack processing fee expense account 6100 is missing or has the wrong account type';
  END IF;
END;
$account_assert$;

CREATE OR REPLACE FUNCTION private.get_user_balance_system(
  p_user_id uuid,
  p_party_type public.payout_party_type
)
RETURNS TABLE(
  gross_allocated_kobo bigint,
  pending_payout_kobo bigint,
  approved_payout_kobo bigint,
  paid_kobo bigint,
  refund_reserved_kobo bigint,
  available_kobo bigint
)
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_gross bigint := 0;
  v_pending bigint := 0;
  v_approved bigint := 0;
  v_paid bigint := 0;
  v_refund_reserved bigint := 0;
BEGIN
  IF p_user_id IS NULL OR p_party_type IS NULL THEN
    RAISE EXCEPTION 'A user and payout party type are required' USING ERRCODE='22023';
  END IF;

  IF p_party_type = 'landlord' THEN
    -- Split each landlord payable by the current ownership shares. Non-primary
    -- owners receive floored shares; the primary owner receives the exact
    -- remainder so rounding can never create or destroy kobo.
    WITH base AS (
      SELECT e.id, po.landlord_user_id, po.is_primary_owner,
        CASE
          WHEN e.source_type = 'refund_reversal' THEN -e.debit_kobo
          WHEN e.reversal_of_id IS NULL THEN e.credit_kobo
          ELSE 0
        END::numeric AS signed_amount,
        po.ownership_share
      FROM public.financial_ledger_entries e
      JOIN public.bookings b ON b.id = e.booking_id
      JOIN public.property_ownerships po ON po.property_id = b.property_id
      WHERE e.account_code IN ('3000','3100')
    ), shares AS (
      SELECT *,
        CASE WHEN signed_amount < 0
          THEN -floor(abs(signed_amount) * ownership_share / 100)::bigint
          ELSE floor(signed_amount * ownership_share / 100)::bigint
        END AS floor_share,
        sum(CASE WHEN signed_amount < 0
          THEN -floor(abs(signed_amount) * ownership_share / 100)
          ELSE floor(signed_amount * ownership_share / 100)
        END) FILTER (WHERE NOT is_primary_owner) OVER (PARTITION BY id) AS non_primary_floor_total
      FROM base
    )
    SELECT coalesce(sum(
      CASE WHEN is_primary_owner
        THEN (signed_amount - coalesce(non_primary_floor_total,0))::bigint
        ELSE floor_share
      END
    ),0)::bigint
    INTO v_gross
    FROM shares
    WHERE landlord_user_id = p_user_id;

    WITH base AS (
      SELECT r.id, components.component, po.landlord_user_id, po.is_primary_owner,
        components.reserved_amount::numeric AS reserved_amount,
        po.ownership_share
      FROM public.refunds r
      JOIN public.booking_financial_allocations a ON a.booking_id = r.booking_id
      JOIN public.bookings b ON b.id = r.booking_id
      JOIN public.property_ownerships po ON po.property_id = b.property_id
      CROSS JOIN LATERAL (VALUES
        ('rent', a.rent_kobo),
        ('legal', a.legal_fee_kobo)
      ) AS components(component,reserved_amount)
      WHERE r.status = 'approved'
        AND r.provider_status IS DISTINCT FROM 'processed'
        AND r.provider_status IS DISTINCT FROM 'failed'
    ), shares AS (
      SELECT *,
        floor(reserved_amount * ownership_share / 100)::bigint AS floor_share,
        sum(floor(reserved_amount * ownership_share / 100))
          FILTER (WHERE NOT is_primary_owner) OVER (PARTITION BY id,component) AS non_primary_floor_total
      FROM base
    )
    SELECT coalesce(sum(
      CASE WHEN is_primary_owner
        THEN (reserved_amount - coalesce(non_primary_floor_total,0))::bigint
        ELSE floor_share
      END
    ),0)::bigint
    INTO v_refund_reserved
    FROM shares
    WHERE landlord_user_id = p_user_id;
  ELSE
    SELECT coalesce(sum(
      CASE
        WHEN e.source_type = 'refund_reversal' THEN -e.debit_kobo
        WHEN e.reversal_of_id IS NULL THEN e.credit_kobo
        ELSE 0
      END
    ), 0)::bigint
    INTO v_gross
    FROM public.financial_ledger_entries e
    JOIN public.booking_financial_allocations a ON a.booking_id = e.booking_id
    WHERE e.account_code = '4000'
      AND a.referrer_user_id = p_user_id
      AND a.referrer_attributed = true;

    SELECT coalesce(sum(a.finding_fee_kobo),0)::bigint
    INTO v_refund_reserved
    FROM public.refunds r
    JOIN public.booking_financial_allocations a ON a.booking_id = r.booking_id
    WHERE r.status = 'approved'
      AND r.provider_status IS DISTINCT FROM 'processed'
        AND r.provider_status IS DISTINCT FROM 'failed'
      AND a.referrer_user_id = p_user_id
      AND a.referrer_attributed = true;
  END IF;

  SELECT
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'pending'),0)::bigint,
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'approved'),0)::bigint,
    coalesce(sum(amount_kobo) FILTER (WHERE status = 'executed'),0)::bigint
  INTO v_pending, v_approved, v_paid
  FROM public.payout_requests
  WHERE request_user_id = p_user_id
    AND party_type = p_party_type;

  RETURN QUERY SELECT
    v_gross, v_pending, v_approved, v_paid, v_refund_reserved,
    v_gross - v_pending - v_approved - v_paid - v_refund_reserved;
END;
$function$;

REVOKE ALL ON FUNCTION private.get_user_balance_system(uuid,public.payout_party_type)
  FROM PUBLIC, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION private.post_refund_ledger_reversal(p_refund_id uuid)
RETURNS uuid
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
  v_original_debits numeric;
  v_original_credits numeric;
  v_existing_count bigint;
  v_existing_transaction uuid;
  v_reversal_transaction uuid := gen_random_uuid();
  v_reversal_count bigint;
  v_reversal_debits numeric;
  v_reversal_credits numeric;
  v_fee_entry_count bigint;
  v_provider_amount bigint;
  v_requested_amount bigint;
  v_provider_fee bigint;
  v_fee_amount bigint;
BEGIN
  SELECT * INTO v_refund
  FROM public.refunds
  WHERE id = p_refund_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found' USING ERRCODE='P0002'; END IF;
  IF v_refund.status <> 'processed' OR v_refund.provider_status <> 'processed' THEN
    RAISE EXCEPTION 'Only a provider-processed refund can reverse the ledger' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_payment
  FROM public.payment_attempts
  WHERE id = v_refund.payment_attempt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund payment attempt not found' USING ERRCODE='P0002'; END IF;

  v_provider_amount := coalesce(
    nullif(v_payment.provider_response->>'total_charged','')::bigint,
    nullif(v_payment.provider_response->>'amount','')::bigint,
    v_payment.amount_kobo
  );
  v_requested_amount := coalesce(
    nullif(v_payment.provider_response->>'amount','')::bigint,
    nullif(v_payment.provider_response->>'requested_amount','')::bigint,
    v_payment.amount_kobo
  );
  v_provider_fee := coalesce(nullif(v_payment.provider_response->>'fees','')::bigint,0);

  IF upper(v_payment.currency) <> 'NGN' THEN
    RAISE EXCEPTION 'Only NGN refunds are supported by the financial ledger';
  END IF;
  IF v_refund.amount_kobo <> v_provider_amount
     OR v_requested_amount <> v_payment.amount_kobo THEN
    RAISE EXCEPTION 'Refund must match the full verified Paystack transaction and requested booking amount'
      USING ERRCODE='23514';
  END IF;
  v_fee_amount := v_refund.amount_kobo - v_requested_amount;
  IF v_fee_amount < 0 OR v_fee_amount <> v_provider_fee THEN
    RAISE EXCEPTION 'Paystack fee difference does not reconcile to the verified provider response'
      USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_allocation
  FROM public.booking_financial_allocations
  WHERE booking_id = v_refund.booking_id;

  IF FOUND THEN
    IF v_allocation.total_kobo <> v_requested_amount THEN
      RAISE EXCEPTION 'Refund requested amount does not match the immutable booking allocation'
        USING ERRCODE='23514';
    END IF;
    v_original_transaction := v_allocation.transaction_id;
  ELSE
    -- Repair a historical confirmed booking whose successful payment was not
    -- allocated. The allocation RPC is idempotent and rechecks the snapshot.
    SELECT * INTO v_booking
    FROM public.bookings
    WHERE id = v_refund.booking_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Refund booking not found' USING ERRCODE='P0002'; END IF;

    IF v_booking.status IN ('confirmed','checked_in','occupied','checked_out','completed')
       AND v_payment.reconciliation_status = 'ok' THEN
      PERFORM public.allocate_booking_finances(v_refund.booking_id);
      SELECT * INTO v_allocation
      FROM public.booking_financial_allocations
      WHERE booking_id = v_refund.booking_id;
    END IF;

    IF v_allocation.booking_id IS NOT NULL THEN
      IF v_allocation.total_kobo <> v_requested_amount THEN
        RAISE EXCEPTION 'Refund requested amount does not match the immutable booking allocation'
          USING ERRCODE='23514';
      END IF;
      v_original_transaction := v_allocation.transaction_id;
    ELSE
      -- A late or unavailable-unit payment was captured but never became a
      -- booking allocation. Record it as a refund liability before reversing
      -- it, so the refund still has a complete, balanced audit trail.
      IF v_payment.reconciliation_status::text NOT IN ('late_payment','unit_unavailable')
         OR v_payment.currency <> 'NGN' THEN
        RAISE EXCEPTION 'Payment has no allocation and is not an eligible late-payment refund'
          USING ERRCODE='23514';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.financial_ledger_entries
        WHERE booking_id = v_refund.booking_id
          AND source_type <> 'late_payment_receipt'
      ) THEN
        RAISE EXCEPTION 'Booking has ledger entries without an allocation snapshot; manual reconciliation is required'
          USING ERRCODE='23514';
      END IF;

      SELECT count(*), (array_agg(transaction_id))[1]
      INTO v_original_count, v_late_receipt_transaction
      FROM public.financial_ledger_entries
      WHERE source_type = 'late_payment_receipt'
        AND source_id = v_payment.id;

      IF v_original_count = 0 THEN
        v_late_receipt_transaction := gen_random_uuid();
        INSERT INTO public.financial_ledger_entries(
          transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
          account_code,debit_kobo,credit_kobo,currency,description,actor_user_id,idempotency_key
        ) VALUES
        (
          v_late_receipt_transaction,'payment_received','late_payment_receipt',v_payment.id,
          v_refund.booking_id,v_payment.id,'1000',v_requested_amount,0,'NGN',
          'Late Paystack payment received pending refund reconciliation',NULL,
          'late-payment-receipt:'||v_payment.id::text||':clearing'
        ),
        (
          v_late_receipt_transaction,'refund_liability','late_payment_receipt',v_payment.id,
          v_refund.booking_id,v_payment.id,'6000',0,v_requested_amount,'NGN',
          'Late Paystack payment held as refund liability',NULL,
          'late-payment-receipt:'||v_payment.id::text||':liability'
        );
      ELSIF v_original_count <> 2 THEN
        RAISE EXCEPTION 'Late-payment receipt journal is incomplete; manual reconciliation is required'
          USING ERRCODE='23514';
      END IF;
      v_original_transaction := v_late_receipt_transaction;
    END IF;
  END IF;

  SELECT count(*), coalesce(sum(debit_kobo),0), coalesce(sum(credit_kobo),0)
  INTO v_original_count, v_original_debits, v_original_credits
  FROM public.financial_ledger_entries
  WHERE transaction_id = v_original_transaction
    AND reversal_of_id IS NULL;

  IF v_original_count = 0 OR v_original_debits <> v_original_credits THEN
    RAISE EXCEPTION 'Original booking/payment ledger transaction is missing or unbalanced'
      USING ERRCODE='23514';
  END IF;

  SELECT count(*), (array_agg(transaction_id))[1]
  INTO v_existing_count, v_existing_transaction
  FROM public.financial_ledger_entries
  WHERE source_type = 'refund_reversal'
    AND source_id = p_refund_id;

  IF v_existing_count > 0 THEN
    SELECT count(*) INTO v_fee_entry_count
    FROM public.financial_ledger_entries
    WHERE source_type = 'refund_fee_expense'
      AND source_id = p_refund_id;
    IF v_existing_count <> v_original_count
       OR v_fee_entry_count <> CASE WHEN v_fee_amount > 0 THEN 2 ELSE 0 END
       OR EXISTS (
         SELECT 1 FROM public.financial_ledger_entries
         WHERE transaction_id = v_existing_transaction
         GROUP BY transaction_id
         HAVING sum(debit_kobo) <> sum(credit_kobo)
       ) THEN
      RAISE EXCEPTION 'An incomplete or unbalanced refund journal already exists; manual reconciliation is required'
        USING ERRCODE='23514';
    END IF;
    RETURN v_existing_transaction;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.financial_ledger_entries original
    JOIN public.financial_ledger_entries reversal
      ON reversal.reversal_of_id = original.id
    WHERE original.transaction_id = v_original_transaction
      AND original.reversal_of_id IS NULL
  ) THEN
    RAISE EXCEPTION 'A booking/payment allocation entry has already been reversed; manual reconciliation is required'
      USING ERRCODE='23514';
  END IF;

  INSERT INTO public.financial_ledger_entries(
    transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
    account_code,debit_kobo,credit_kobo,currency,description,effective_at,
    actor_user_id,idempotency_key,reversal_of_id
  )
  SELECT
    v_reversal_transaction,'reversal','refund_reversal',p_refund_id,
    original.booking_id,original.payment_attempt_id,original.account_code,
    original.credit_kobo,original.debit_kobo,original.currency,
    'Refund reversal: '||coalesce(original.description,'booking allocation'),
    now(),NULL,
    'refund:'||p_refund_id::text||':reverse:'||original.id::text,
    original.id
  FROM public.financial_ledger_entries original
  WHERE original.transaction_id = v_original_transaction
    AND original.reversal_of_id IS NULL
  ORDER BY original.id
  ON CONFLICT (source_type,source_id,idempotency_key)
    WHERE idempotency_key IS NOT NULL DO NOTHING;

  IF v_fee_amount > 0 THEN
    INSERT INTO public.financial_ledger_entries(
      transaction_id,entry_type,source_type,source_id,booking_id,payment_attempt_id,
      account_code,debit_kobo,credit_kobo,currency,description,effective_at,
      actor_user_id,idempotency_key
    ) VALUES
    (
      v_reversal_transaction,'adjustment','refund_fee_expense',p_refund_id,
      v_refund.booking_id,v_payment.id,'6100',v_fee_amount,0,'NGN',
      'Non-refundable Paystack processing fee on full refund',now(),NULL,
      'refund:'||p_refund_id::text||':paystack-fee-expense'
    ),
    (
      v_reversal_transaction,'adjustment','refund_fee_expense',p_refund_id,
      v_refund.booking_id,v_payment.id,'1000',0,v_fee_amount,'NGN',
      'Paystack processing fee settlement on full refund',now(),NULL,
      'refund:'||p_refund_id::text||':paystack-fee-clearing'
    )
    ON CONFLICT (source_type,source_id,idempotency_key)
      WHERE idempotency_key IS NOT NULL DO NOTHING;
  END IF;

  SELECT count(*), coalesce(sum(debit_kobo),0), coalesce(sum(credit_kobo),0)
  INTO v_reversal_count, v_reversal_debits, v_reversal_credits
  FROM public.financial_ledger_entries
  WHERE source_type = 'refund_reversal'
    AND source_id = p_refund_id;

  SELECT count(*) INTO v_fee_entry_count
  FROM public.financial_ledger_entries
  WHERE source_type = 'refund_fee_expense'
    AND source_id = p_refund_id;

  IF v_reversal_count <> v_original_count
     OR v_fee_entry_count <> CASE WHEN v_fee_amount > 0 THEN 2 ELSE 0 END THEN
    RAISE EXCEPTION 'Refund reversal journal is incomplete'
      USING ERRCODE='23514';
  END IF;

  SELECT coalesce(sum(debit_kobo),0), coalesce(sum(credit_kobo),0)
  INTO v_reversal_debits, v_reversal_credits
  FROM public.financial_ledger_entries
  WHERE transaction_id = v_reversal_transaction;

  IF v_reversal_debits <> v_reversal_credits THEN
    RAISE EXCEPTION 'Refund reversal journal is unbalanced'
      USING ERRCODE='23514';
  END IF;

  RETURN v_reversal_transaction;
END;
$function$;

REVOKE ALL ON FUNCTION private.post_refund_ledger_reversal(uuid)
  FROM PUBLIC, anon, authenticated, service_role;


CREATE OR REPLACE FUNCTION public.claim_paystack_refund_initiation(p_refund_id uuid, p_actor_id uuid, p_user_agent text DEFAULT NULL::text, p_correlation_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(refund_id uuid, payment_reference text, amount_kobo bigint, currency text, provider_refund_reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_payment public.payment_attempts; v_allocation public.booking_financial_allocations; v_provider_amount bigint; v_requested_amount bigint; v_provider_fee bigint; v_refund_reference text;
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
  v_requested_amount := coalesce(nullif(v_payment.provider_response->>'amount','')::bigint,nullif(v_payment.provider_response->>'requested_amount','')::bigint,v_payment.amount_kobo);
  v_provider_fee := coalesce(nullif(v_payment.provider_response->>'fees','')::bigint,0);
  IF upper(v_payment.currency) <> 'NGN' THEN
    RAISE EXCEPTION 'Only NGN refunds are supported by the financial ledger';
  END IF;
  IF v_refund.amount_kobo <= 0 OR v_refund.amount_kobo <> v_provider_amount
     OR v_requested_amount <> v_payment.amount_kobo
     OR v_refund.amount_kobo - v_requested_amount <> v_provider_fee THEN
    RAISE EXCEPTION 'Refund must match the full verified Paystack transaction, requested booking amount and provider fee';
  END IF;
  SELECT * INTO v_allocation
  FROM public.booking_financial_allocations
  WHERE booking_id = v_refund.booking_id;
  IF FOUND AND v_allocation.total_kobo <> v_requested_amount THEN
    RAISE EXCEPTION 'Refund requested amount does not match the immutable booking allocation; manual reconciliation is required'
      USING ERRCODE='23514';
  END IF;
  IF NOT FOUND AND v_payment.reconciliation_status::text NOT IN ('late_payment','unit_unavailable') THEN
    RAISE EXCEPTION 'Only a confirmed allocation or a verified late-payment exception can be refunded automatically'
      USING ERRCODE='23514';
  END IF;
  IF NOT FOUND AND EXISTS (
    SELECT 1 FROM public.financial_ledger_entries
    WHERE booking_id = v_refund.booking_id AND source_type <> 'late_payment_receipt'
  ) THEN
    RAISE EXCEPTION 'Booking has incomplete ledger entries; manual reconciliation is required'
      USING ERRCODE='23514';
  END IF;
  v_refund_reference := coalesce(v_refund.provider_refund_reference,'NLREF-'||replace(v_refund.id::text,'-',''));
  UPDATE public.refunds SET provider_status='submitting',provider_refund_reference=v_refund_reference,processing_started_at=now(),processing_started_by=p_actor_id,provider_attempt_count=provider_attempt_count+1,provider_failure_reason=NULL WHERE id=p_refund_id;
  INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value,user_agent,correlation_id)
  VALUES('finance.reconciliation_exception',p_actor_id,'refund',p_refund_id,'warning',jsonb_build_object('event','paystack_refund_submission_started','payment_reference',v_payment.reference,'amount_kobo',v_refund.amount_kobo),p_user_agent,p_correlation_id);
  RETURN QUERY SELECT p_refund_id,v_payment.reference,v_refund.amount_kobo,v_refund.currency,v_refund_reference;
END;
$function$;


CREATE OR REPLACE FUNCTION public.record_paystack_refund_submission(p_refund_id uuid, p_provider_refund_id text, p_provider_refund_reference text, p_provider_status text, p_provider_response jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_ledger_transaction_id uuid;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_provider_response IS NULL OR jsonb_typeof(p_provider_response)<>'object' THEN RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund response'; END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status NOT IN ('approved','processed') THEN
    RAISE EXCEPTION 'Refund must be approved before provider status can be recorded' USING ERRCODE='23514';
  END IF;
  IF v_refund.provider_status IN ('pending','processing','needs-attention','failed','processed') THEN
    IF v_refund.provider_status = 'processed' THEN
      PERFORM private.post_refund_ledger_reversal(p_refund_id);
    END IF;
    RETURN p_refund_id;
  END IF;
  IF v_refund.provider_status NOT IN ('submitting','submission_unknown') THEN RAISE EXCEPTION 'Refund submission is not currently claimed or awaiting reconciliation'; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_response,provider_submitted_at=coalesce(provider_submitted_at,now()),provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_response->>'message','Paystack refund request failed') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    v_ledger_transaction_id := private.post_refund_ledger_reversal(p_refund_id);
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',
      jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',v_refund.amount_kobo,
        'ledger_reversal_transaction_id',v_ledger_transaction_id));
  END IF;
  RETURN p_refund_id;
END;
$function$;


CREATE OR REPLACE FUNCTION public.record_paystack_refund_webhook(p_refund_id uuid, p_provider_status text, p_provider_refund_id text, p_provider_refund_reference text, p_amount_kobo bigint, p_currency text, p_provider_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE v_refund public.refunds; v_ledger_transaction_id uuid;
BEGIN
  IF p_refund_id IS NULL OR p_provider_status NOT IN ('pending','processing','needs-attention','failed','processed') OR p_amount_kobo IS NULL OR p_amount_kobo<=0 OR upper(coalesce(p_currency,''))<>'NGN' OR p_provider_payload IS NULL OR jsonb_typeof(p_provider_payload)<>'object' THEN
    RAISE EXCEPTION USING errcode='22023',message='Invalid Paystack refund webhook';
  END IF;
  SELECT * INTO v_refund FROM public.refunds WHERE id=p_refund_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found'; END IF;
  IF v_refund.status NOT IN ('approved','processed') THEN
    RAISE EXCEPTION 'Refund must be approved before accepting a provider refund event' USING ERRCODE='23514';
  END IF;
  IF nullif(p_provider_refund_reference,'') IS NOT NULL
     AND nullif(v_refund.provider_refund_reference,'') IS NOT NULL
     AND lower(p_provider_refund_reference) <> lower(v_refund.provider_refund_reference) THEN
    RAISE EXCEPTION 'Paystack refund reference mismatch' USING ERRCODE='22023';
  END IF;
  IF p_amount_kobo<>v_refund.amount_kobo OR upper(v_refund.currency)<>upper(p_currency) THEN RAISE EXCEPTION USING errcode='22023',message='Paystack refund amount or currency mismatch'; END IF;
  IF v_refund.provider_status='processed' THEN
    PERFORM private.post_refund_ledger_reversal(p_refund_id);
    RETURN p_refund_id;
  END IF;
  IF v_refund.provider_status='failed' AND p_provider_status<>'processed' THEN RETURN p_refund_id; END IF;
  IF v_refund.provider_status IN ('processing','needs-attention') AND p_provider_status='pending' THEN RETURN p_refund_id; END IF;
  UPDATE public.refunds SET provider_status=p_provider_status,provider_refund_id=coalesce(nullif(p_provider_refund_id,''),provider_refund_id),provider_refund_reference=coalesce(nullif(p_provider_refund_reference,''),provider_refund_reference),provider_response=p_provider_payload,provider_updated_at=now(),provider_failure_reason=CASE WHEN p_provider_status='failed' THEN coalesce(p_provider_payload->>'message','Paystack reported refund failure') ELSE NULL END,status=CASE WHEN p_provider_status='processed' THEN 'processed' ELSE status END,processed_at=CASE WHEN p_provider_status='processed' THEN now() ELSE processed_at END WHERE id=p_refund_id;
  IF p_provider_status='processed' THEN
    v_ledger_transaction_id := private.post_refund_ledger_reversal(p_refund_id);
    UPDATE public.payment_attempts SET status='reversed',updated_at=now() WHERE id=v_refund.payment_attempt_id AND status::text='success';
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value)
    VALUES('refund.processed',NULL,'refund',p_refund_id,'warning',
      jsonb_build_object('provider_refund_id',p_provider_refund_id,'amount_kobo',p_amount_kobo,
        'ledger_reversal_transaction_id',v_ledger_transaction_id));
  ELSIF p_provider_status='failed' THEN
    INSERT INTO public.audit_logs(action,actor_user_id,resource_type,resource_id,severity,new_value) VALUES('finance.reconciliation_exception',NULL,'refund',p_refund_id,'critical',jsonb_build_object('event','paystack_refund_failed','provider_refund_id',p_provider_refund_id));
  END IF;
  RETURN p_refund_id;
END;
$function$;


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
