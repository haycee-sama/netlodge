BEGIN;

CREATE OR REPLACE FUNCTION public.run_financial_reconciliation()
RETURNS TABLE(issue_type text,issue_count bigint,sample_detail jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','auth'
AS $function$
BEGIN
  RETURN QUERY
    SELECT 'payment_reconciliation_non_ok'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('payment_attempt_id',pa.id,'status',pa.reconciliation_status) ORDER BY pa.created_at)
        FROM (
          SELECT id,reconciliation_status,created_at FROM public.payment_attempts
          WHERE reconciliation_status IS DISTINCT FROM 'ok' ORDER BY created_at LIMIT 5
        ) pa
      ),'[]'::jsonb)
    FROM public.payment_attempts
    WHERE reconciliation_status IS DISTINCT FROM 'ok';

  RETURN QUERY
    SELECT 'unbalanced_journals'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('transaction_id',v.transaction_id,'imbalance',v.imbalance))
        FROM (SELECT transaction_id,imbalance FROM public.v_unbalanced_journals LIMIT 5) v
      ),'[]'::jsonb)
    FROM public.v_unbalanced_journals v;

  RETURN QUERY
    SELECT 'duplicate_provider_refs'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('provider_tx_ref',v.provider_tx_ref,'count',v.success_count))
        FROM (SELECT provider_tx_ref,success_count FROM public.v_duplicate_provider_refs LIMIT 5) v
      ),'[]'::jsonb)
    FROM public.v_duplicate_provider_refs v;

  RETURN QUERY
    SELECT 'refunds_exceeding_captured'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('booking_id',v.booking_id,'overrefund',v.overrefund_amount))
        FROM (SELECT booking_id,overrefund_amount FROM public.v_refunds_exceeding_captured LIMIT 5) v
      ),'[]'::jsonb)
    FROM public.v_refunds_exceeding_captured v;

  RETURN QUERY
    SELECT 'successful_payments_without_ledger_entry'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('payment_attempt_id',x.id,'booking_id',x.booking_id))
        FROM (
          SELECT pa2.id,pa2.booking_id FROM public.payment_attempts pa2
          WHERE pa2.status='success'
            AND NOT EXISTS(
              SELECT 1 FROM public.financial_ledger_entries fle
              WHERE fle.payment_attempt_id=pa2.id AND fle.entry_type='payment_received'
            )
          LIMIT 5
        ) x
      ),'[]'::jsonb)
    FROM public.payment_attempts pa
    WHERE pa.status='success'
      AND NOT EXISTS(
        SELECT 1 FROM public.financial_ledger_entries fle
        WHERE fle.payment_attempt_id=pa.id AND fle.entry_type='payment_received'
      );

  RETURN QUERY
    SELECT 'invalid_paystack_fee_data'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('payment_attempt_id',x.id,'reference',x.reference))
        FROM (
          SELECT id,reference FROM public.payment_attempts
          WHERE status='success' AND provider_verified_at IS NOT NULL
            AND provider_response ? 'fees'
            AND coalesce(provider_response->>'fees','') !~ '^[0-9]+$'
          LIMIT 5
        ) x
      ),'[]'::jsonb)
    FROM public.payment_attempts
    WHERE status='success' AND provider_verified_at IS NOT NULL
      AND provider_response ? 'fees'
      AND coalesce(provider_response->>'fees','') !~ '^[0-9]+$';

  RETURN QUERY
    SELECT 'paystack_fee_journal_exceptions'::text,count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'payment_attempt_id',x.id,'reference',x.reference,'fee_kobo',x.fee_kobo,
          'journal_rows',x.journal_rows,'transaction_count',x.transaction_count
        ) ORDER BY x.created_at)
        FROM (
          SELECT pa.id,pa.reference,pa.created_at,
            (pa.provider_response->>'fees')::bigint AS fee_kobo,
            count(fle.id) AS journal_rows,
            count(DISTINCT fle.transaction_id) AS transaction_count,
            coalesce(sum(fle.debit_kobo),0) AS debits,
            coalesce(sum(fle.credit_kobo),0) AS credits,
            count(fle.id) FILTER(
              WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
                AND fle.credit_kobo=0
            ) AS expense_lines,
            count(fle.id) FILTER(
              WHERE fle.account_code='1000' AND fle.debit_kobo=0
                AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
            ) AS clearing_lines
          FROM public.payment_attempts pa
          LEFT JOIN public.financial_ledger_entries fle
            ON fle.source_type='paystack_fee_expense' AND fle.source_id=pa.id
          WHERE pa.status='success' AND pa.provider_verified_at IS NOT NULL
            AND coalesce(pa.provider_response->>'fees','') ~ '^[0-9]+
            AND NOT EXISTS(
              SELECT 1 FROM public.refunds r
              JOIN public.financial_ledger_entries legacy_fee
                ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
              WHERE r.payment_attempt_id=pa.id
            )
          GROUP BY pa.id
          HAVING count(fle.id)<>2
            OR count(DISTINCT fle.transaction_id)<>1
            OR coalesce(sum(fle.debit_kobo),0)<>(pa.provider_response->>'fees')::bigint
            OR coalesce(sum(fle.credit_kobo),0)<>(pa.provider_response->>'fees')::bigint
            OR count(fle.id) FILTER(
              WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
                AND fle.credit_kobo=0
            )<>1
            OR count(fle.id) FILTER(
              WHERE fle.account_code='1000' AND fle.debit_kobo=0
                AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
            )<>1
        ) x
      ),'[]'::jsonb)
    FROM (
      SELECT pa.id,pa.reference,pa.created_at
      FROM public.payment_attempts pa
      LEFT JOIN public.financial_ledger_entries fle
        ON fle.source_type='paystack_fee_expense' AND fle.source_id=pa.id
      WHERE pa.status='success' AND pa.provider_verified_at IS NOT NULL
        AND coalesce(nullif(pa.provider_response->>'fees','')::bigint,0)>0
        AND NOT EXISTS(
          SELECT 1 FROM public.refunds r
          JOIN public.financial_ledger_entries legacy_fee
            ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
          WHERE r.payment_attempt_id=pa.id
        )
      GROUP BY pa.id
      HAVING count(fle.id)<>2
        OR count(DISTINCT fle.transaction_id)<>1
        OR coalesce(sum(fle.debit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR coalesce(sum(fle.credit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR count(fle.id) FILTER(
          WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
            AND fle.credit_kobo=0
        )<>1
        OR count(fle.id) FILTER(
          WHERE fle.account_code='1000' AND fle.debit_kobo=0
            AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
        )<>1
    ) exceptions;

  RETURN;
END;
$function$;

COMMIT;

            AND (pa.provider_response->>'fees')::bigint>0
            AND NOT EXISTS(
              SELECT 1 FROM public.refunds r
              JOIN public.financial_ledger_entries legacy_fee
                ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
              WHERE r.payment_attempt_id=pa.id
            )
          GROUP BY pa.id
          HAVING count(fle.id)<>2
            OR count(DISTINCT fle.transaction_id)<>1
            OR coalesce(sum(fle.debit_kobo),0)<>(pa.provider_response->>'fees')::bigint
            OR coalesce(sum(fle.credit_kobo),0)<>(pa.provider_response->>'fees')::bigint
            OR count(fle.id) FILTER(
              WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
                AND fle.credit_kobo=0
            )<>1
            OR count(fle.id) FILTER(
              WHERE fle.account_code='1000' AND fle.debit_kobo=0
                AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
            )<>1
        ) x
      ),'[]'::jsonb)
    FROM (
      SELECT pa.id,pa.reference,pa.created_at
      FROM public.payment_attempts pa
      LEFT JOIN public.financial_ledger_entries fle
        ON fle.source_type='paystack_fee_expense' AND fle.source_id=pa.id
      WHERE pa.status='success' AND pa.provider_verified_at IS NOT NULL
        AND coalesce(pa.provider_response->>'fees','') ~ '^[0-9]+
        AND NOT EXISTS(
          SELECT 1 FROM public.refunds r
          JOIN public.financial_ledger_entries legacy_fee
            ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
          WHERE r.payment_attempt_id=pa.id
        )
      GROUP BY pa.id
      HAVING count(fle.id)<>2
        OR count(DISTINCT fle.transaction_id)<>1
        OR coalesce(sum(fle.debit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR coalesce(sum(fle.credit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR count(fle.id) FILTER(
          WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
            AND fle.credit_kobo=0
        )<>1
        OR count(fle.id) FILTER(
          WHERE fle.account_code='1000' AND fle.debit_kobo=0
            AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
        )<>1
    ) exceptions;

  RETURN;
END;
$function$;

COMMIT;

            AND (pa.provider_response->>'fees')::bigint>0
        AND NOT EXISTS(
          SELECT 1 FROM public.refunds r
          JOIN public.financial_ledger_entries legacy_fee
            ON legacy_fee.source_type='refund_fee_expense' AND legacy_fee.source_id=r.id
          WHERE r.payment_attempt_id=pa.id
        )
      GROUP BY pa.id
      HAVING count(fle.id)<>2
        OR count(DISTINCT fle.transaction_id)<>1
        OR coalesce(sum(fle.debit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR coalesce(sum(fle.credit_kobo),0)<>(pa.provider_response->>'fees')::bigint
        OR count(fle.id) FILTER(
          WHERE fle.account_code='6100' AND fle.debit_kobo=(pa.provider_response->>'fees')::bigint
            AND fle.credit_kobo=0
        )<>1
        OR count(fle.id) FILTER(
          WHERE fle.account_code='1000' AND fle.debit_kobo=0
            AND fle.credit_kobo=(pa.provider_response->>'fees')::bigint
        )<>1
    ) exceptions;

  RETURN;
END;
$function$;

COMMIT;
