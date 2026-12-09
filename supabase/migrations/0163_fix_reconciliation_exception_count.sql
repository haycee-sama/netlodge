-- NetLodge migration 0163: correct payment reconciliation exception counting.
-- The previous routine used COUNT(*) without a FROM clause, which returns
-- one result row even when there are no payment attempts.
BEGIN;

CREATE OR REPLACE FUNCTION public.run_financial_reconciliation()
RETURNS TABLE (
  issue_type text,
  issue_count bigint,
  sample_detail jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
BEGIN
  -- Payment attempts whose reconciliation state is anything other than ok.
  RETURN QUERY
    SELECT
      'payment_reconciliation_non_ok'::text,
      count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'payment_attempt_id', pa.id,
            'status', pa.reconciliation_status
          ) ORDER BY pa.created_at
        )
        FROM (
          SELECT id, reconciliation_status, created_at
          FROM public.payment_attempts
          WHERE reconciliation_status IS DISTINCT FROM 'ok'
          ORDER BY created_at
          LIMIT 5
        ) pa
      ), '[]'::jsonb)
    FROM public.payment_attempts
    WHERE reconciliation_status IS DISTINCT FROM 'ok';

  -- Unbalanced journals.
  RETURN QUERY
    SELECT
      'unbalanced_journals'::text,
      count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('transaction_id', v.transaction_id, 'imbalance', v.imbalance))
        FROM (SELECT transaction_id, imbalance FROM public.v_unbalanced_journals LIMIT 5) v
      ), '[]'::jsonb)
    FROM public.v_unbalanced_journals v;

  -- Duplicate provider references.
  RETURN QUERY
    SELECT
      'duplicate_provider_refs'::text,
      count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('provider_tx_ref', v.provider_tx_ref, 'count', v.success_count))
        FROM (SELECT provider_tx_ref, success_count FROM public.v_duplicate_provider_refs LIMIT 5) v
      ), '[]'::jsonb)
    FROM public.v_duplicate_provider_refs v;

  -- Refunds exceeding captured amounts.
  RETURN QUERY
    SELECT
      'refunds_exceeding_captured'::text,
      count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('booking_id', v.booking_id, 'overrefund', v.overrefund_amount))
        FROM (SELECT booking_id, overrefund_amount FROM public.v_refunds_exceeding_captured LIMIT 5) v
      ), '[]'::jsonb)
    FROM public.v_refunds_exceeding_captured v;

  -- Successful payments without a payment_received ledger entry.
  RETURN QUERY
    SELECT
      'successful_payments_without_ledger_entry'::text,
      count(*)::bigint,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('payment_attempt_id', x.id, 'booking_id', x.booking_id))
        FROM (
          SELECT pa2.id, pa2.booking_id
          FROM public.payment_attempts pa2
          WHERE pa2.status = 'success'
            AND NOT EXISTS (
              SELECT 1
              FROM public.financial_ledger_entries fle
              WHERE fle.payment_attempt_id = pa2.id
                AND fle.entry_type = 'payment_received'
            )
          LIMIT 5
        ) x
      ), '[]'::jsonb)
    FROM public.payment_attempts pa
    WHERE pa.status = 'success'
      AND NOT EXISTS (
        SELECT 1
        FROM public.financial_ledger_entries fle
        WHERE fle.payment_attempt_id = pa.id
          AND fle.entry_type = 'payment_received'
      );

  RETURN;
END;
$function$;

COMMIT;
