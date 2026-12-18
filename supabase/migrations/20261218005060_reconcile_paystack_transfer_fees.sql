BEGIN;

CREATE OR REPLACE FUNCTION public.run_paystack_transfer_fee_reconciliation()
RETURNS TABLE(issue_type text,issue_count bigint,sample_detail jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','auth'
AS $function$
BEGIN
  RETURN QUERY
  SELECT 'invalid_paystack_transfer_fee_data'::text,count(*)::bigint,
    coalesce(jsonb_agg(jsonb_build_object(
      'attempt_id',x.id,'reference',x.reference,'status',x.status
    )),'[]'::jsonb)
  FROM (
    SELECT id,reference,status
    FROM public.payout_transfer_attempts
    WHERE status IN('success','failed','reversed')
      AND (provider_response ? 'id' OR nullif(provider_response->>'transfer_code','') IS NOT NULL)
      AND coalesce(provider_response->>'fee_charged','') !~ '^[0-9]+$'
    LIMIT 10
  ) x;

  RETURN QUERY
  SELECT 'paystack_transfer_fee_journal_exceptions'::text,count(*)::bigint,
    coalesce(jsonb_agg(jsonb_build_object(
      'attempt_id',x.id,'reference',x.reference,'status',x.status,
      'fee_charged_kobo',x.fee_kobo,'journal_rows',x.journal_rows
    ) ORDER BY x.created_at),'[]'::jsonb)
  FROM (
    SELECT pta.id,pta.reference,pta.status,pta.created_at,
      (pta.provider_response->>'fee_charged')::bigint AS fee_kobo,
      count(fle.id) AS journal_rows,
      count(DISTINCT fle.transaction_id) AS transaction_count,
      coalesce(sum(fle.debit_kobo),0) AS debits,
      coalesce(sum(fle.credit_kobo),0) AS credits,
      count(fle.id) FILTER(
        WHERE fle.account_code='6100' AND fle.debit_kobo=(pta.provider_response->>'fee_charged')::bigint
          AND fle.credit_kobo=0
      ) AS expense_lines,
      count(fle.id) FILTER(
        WHERE fle.account_code='1000' AND fle.debit_kobo=0
          AND fle.credit_kobo=(pta.provider_response->>'fee_charged')::bigint
      ) AS clearing_lines
    FROM public.payout_transfer_attempts pta
    LEFT JOIN public.financial_ledger_entries fle
      ON fle.source_type='paystack_transfer_fee_expense' AND fle.source_id=pta.id
    WHERE pta.status IN('success','failed','reversed')
      AND (pta.provider_response ? 'id' OR nullif(pta.provider_response->>'transfer_code','') IS NOT NULL)
      AND coalesce(pta.provider_response->>'fee_charged','') ~ '^[0-9]+$'
    GROUP BY pta.id,pta.reference,pta.status,pta.created_at,pta.provider_response->>'fee_charged'
    HAVING
      ((pta.provider_response->>'fee_charged')::bigint=0 AND count(fle.id)<>0)
      OR ((pta.provider_response->>'fee_charged')::bigint>0 AND (
        count(fle.id)<>2 OR count(DISTINCT fle.transaction_id)<>1
        OR coalesce(sum(fle.debit_kobo),0)<>(pta.provider_response->>'fee_charged')::bigint
        OR coalesce(sum(fle.credit_kobo),0)<>(pta.provider_response->>'fee_charged')::bigint
        OR count(fle.id) FILTER(
          WHERE fle.account_code='6100' AND fle.debit_kobo=(pta.provider_response->>'fee_charged')::bigint
            AND fle.credit_kobo=0
        )<>1
        OR count(fle.id) FILTER(
          WHERE fle.account_code='1000' AND fle.debit_kobo=0
            AND fle.credit_kobo=(pta.provider_response->>'fee_charged')::bigint
        )<>1
      ))
  ) x;

  RETURN QUERY
  SELECT 'paystack_transfer_fees_breakdown_requires_review'::text,count(*)::bigint,
    coalesce(jsonb_agg(jsonb_build_object(
      'attempt_id',x.id,'reference',x.reference,'breakdown_type',x.breakdown_type
    )),'[]'::jsonb)
  FROM (
    SELECT id,reference,jsonb_typeof(provider_response->'fees_breakdown') AS breakdown_type
    FROM public.payout_transfer_attempts
    WHERE status IN('success','failed','reversed')
      AND (provider_response ? 'id' OR nullif(provider_response->>'transfer_code','') IS NOT NULL)
      AND provider_response ? 'fees_breakdown'
      AND provider_response->'fees_breakdown'<>'null'::jsonb
    LIMIT 10
  ) x;

  RETURN;
END;
$function$;

REVOKE ALL ON FUNCTION public.run_paystack_transfer_fee_reconciliation()
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.run_paystack_transfer_fee_reconciliation() TO service_role;

COMMIT;
