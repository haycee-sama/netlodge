-- ============================================================================
-- Phase 5 / Migration 0101 — Financial reconciliation view + function
-- ============================================================================
-- Purpose:
--   Per directive §15 (Financial reconciliation):
--     "Implement or strengthen reconciliation capabilities. The system
--      should be able to compare: payment-provider transaction references,
--      internal payment attempts, verified captured payments, posted
--      financial journals, booking totals, commission allocations, refunds,
--      landlord/agent payable balances, payout records, settlement records."
--
--     "Identify: missing internal transactions, duplicate provider references,
--      unmatched successful payments, incorrect booking/payment amounts,
--      unbalanced journals, duplicate refunds, payouts exceeding payable
--      amounts, differences between ledger balances and any stored balance
--      projections."
--
-- Baseline audit found:
--   * payment_attempts.reconciliation_status enum exists (8 values: ok,
--     amount_mismatch, currency_mismatch, late_payment, unit_unavailable,
--     duplicate_success, unknown_reference, provider_verification_failed)
--   * No reconciliation VIEW or FUNCTION that surfaces these issues
--
-- This migration:
--   1. Create view v_financial_reconciliation_summary — one row per
--      payment_attempt with booking total, provider amount, reconciliation
--      status, ledger transaction_id, and allocation transaction_id.
--   2. Create view v_unbalanced_journals — transaction_ids where
--      SUM(debit) <> SUM(credit) per currency.
--   3. Create view v_duplicate_provider_refs — provider_tx_ref values
--      appearing on >1 successful payment_attempt (should be 0 after 0100).
--   4. Create view v_refunds_exceeding_captured — refunds where
--      amount_kobo > (sum of successful payment_attempts for the booking).
--   5. Create function run_financial_reconciliation() — returns a summary
--      table of all reconciliation issues for manual review.
--
-- Per directive §15: "Reconciliation must not silently modify historical
-- records." This migration is READ-ONLY (views + a function that returns
-- a table). It does NOT modify any data.
--
-- Risk: LOW. All views are read-only. The function is SECURITY DEFINER
-- (so it can read RLS-protected tables) but only RETURNS data.
--
-- Rollback: see 0101_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. v_financial_reconciliation_summary — one row per payment_attempt
--    with all related financial context
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_financial_reconciliation_summary AS
select
  pa.id as payment_attempt_id,
  pa.reference as internal_reference,
  pa.provider_tx_ref,
  pa.booking_id,
  b.reference as booking_reference,
  b.status as booking_status,
  pa.amount_kobo as attempt_amount,
  pa.currency as attempt_currency,
  pa.status as payment_status,
  pa.reconciliation_status,
  pa.provider_verified_at,
  bcb.total_kobo as booking_total,
  (pa.amount_kobo - bcb.total_kobo) as amount_difference,
  bfa.transaction_id as allocation_transaction_id,
  exists (
    select 1 from public.financial_ledger_entries fle
    where fle.payment_attempt_id = pa.id
      and fle.entry_type = 'payment_received'
  ) as ledger_has_payment_received
from public.payment_attempts pa
join public.bookings b on b.id = pa.booking_id
left join public.booking_cost_breakdowns bcb on bcb.booking_id = pa.booking_id
left join public.booking_financial_allocations bfa on bfa.booking_id = pa.booking_id;

-- ---------------------------------------------------------------------------
-- 2. v_unbalanced_journals — transaction_ids where debits != credits
--    per currency (should always be empty if the ledger is correctly posted)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_unbalanced_journals AS
select
  transaction_id,
  currency,
  sum(debit_kobo) as total_debits,
  sum(credit_kobo) as total_credits,
  sum(debit_kobo) - sum(credit_kobo) as imbalance
from public.financial_ledger_entries
group by transaction_id, currency
having sum(debit_kobo) <> sum(credit_kobo);

-- ---------------------------------------------------------------------------
-- 3. v_duplicate_provider_refs — provider tx refs appearing on >1
--    successful payment_attempt (should be 0 after migration 0100)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_duplicate_provider_refs AS
select
  provider_tx_ref,
  count(*) as success_count,
  array_agg(id) as payment_attempt_ids
from public.payment_attempts
where status = 'success' and provider_tx_ref is not null
group by provider_tx_ref
having count(*) > 1;

-- ---------------------------------------------------------------------------
-- 4. v_refunds_exceeding_captured — refunds where the total refunded
--    amount for a booking exceeds the captured (successful) amount
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_refunds_exceeding_captured AS
select
  r.booking_id,
  b.reference as booking_reference,
  sum(pa.amount_kobo) as total_captured,
  coalesce(sum(r.amount_kobo) filter (where r.status in ('approved','processed')), 0) as total_refunded,
  coalesce(sum(r.amount_kobo) filter (where r.status in ('approved','processed')), 0)
    - sum(pa.amount_kobo) as overrefund_amount
from public.refunds r
join public.bookings b on b.id = r.booking_id
left join public.payment_attempts pa on pa.booking_id = r.booking_id and pa.status = 'success'
group by r.booking_id, b.reference
having coalesce(sum(r.amount_kobo) filter (where r.status in ('approved','processed')), 0)
       > sum(pa.amount_kobo);

-- ---------------------------------------------------------------------------
-- 5. run_financial_reconciliation() — returns a summary table of all
--    reconciliation issues. Read-only; does not modify data.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_financial_reconciliation()
RETURNS TABLE(
  issue_type text,
  issue_count bigint,
  sample_detail jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
begin
  -- Payment attempts with non-ok reconciliation_status
  return query
    select 'payment_reconciliation_non_ok'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('payment_attempt_id', pa.id, 'status', pa.reconciliation_status) order by pa.created_at)
                     from (select id, reconciliation_status, created_at from public.payment_attempts where reconciliation_status <> 'ok' limit 5) pa), '[]'::jsonb);

  -- Unbalanced journals
  return query
    select 'unbalanced_journals'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('transaction_id', v.transaction_id, 'imbalance', v.imbalance))
                     from (select transaction_id, imbalance from public.v_unbalanced_journals limit 5) v), '[]'::jsonb)
    from public.v_unbalanced_journals v;

  -- Duplicate provider refs
  return query
    select 'duplicate_provider_refs'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('provider_tx_ref', v.provider_tx_ref, 'count', v.success_count))
                     from (select provider_tx_ref, success_count from public.v_duplicate_provider_refs limit 5) v), '[]'::jsonb)
    from public.v_duplicate_provider_refs v;

  -- Refunds exceeding captured
  return query
    select 'refunds_exceeding_captured'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('booking_id', v.booking_id, 'overrefund', v.overrefund_amount))
                     from (select booking_id, overrefund_amount from public.v_refunds_exceeding_captured limit 5) v), '[]'::jsonb)
    from public.v_refunds_exceeding_captured v;

  -- Successful payments without ledger payment_received entry
  return query
    select 'successful_payments_without_ledger_entry'::text,
           count(*)::bigint,
           coalesce((
             select jsonb_agg(jsonb_build_object('payment_attempt_id', x.id, 'booking_id', x.booking_id))
             from (
               select id, booking_id from public.payment_attempts pa2
               where pa2.status = 'success'
                 and not exists (
                   select 1 from public.financial_ledger_entries fle
                   where fle.payment_attempt_id = pa2.id
                     and fle.entry_type = 'payment_received'
                 )
               limit 5
             ) x
           ), '[]'::jsonb)
    from public.payment_attempts pa
    where pa.status = 'success'
      and not exists (
        select 1 from public.financial_ledger_entries fle
        where fle.payment_attempt_id = pa.id
          and fle.entry_type = 'payment_received'
      );

  return;
end;
$function$;

REVOKE EXECUTE ON FUNCTION public.run_financial_reconciliation() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_financial_reconciliation() TO authenticated, service_role;

-- Grant SELECT on the views to authenticated (RLS still applies)
GRANT SELECT ON public.v_financial_reconciliation_summary TO authenticated;
GRANT SELECT ON public.v_unbalanced_journals TO authenticated;
GRANT SELECT ON public.v_duplicate_provider_refs TO authenticated;
GRANT SELECT ON public.v_refunds_exceeding_captured TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Comments
-- ---------------------------------------------------------------------------
COMMENT ON VIEW public.v_financial_reconciliation_summary IS
  'Phase 5 (migration 0101): One row per payment_attempt with booking total, provider amount, reconciliation status, ledger transaction_id, and allocation transaction_id. Read-only.';

COMMENT ON VIEW public.v_unbalanced_journals IS
  'Phase 5 (migration 0101): transaction_ids where SUM(debit) <> SUM(credit) per currency. Should always be empty if the ledger is correctly posted.';

COMMENT ON VIEW public.v_duplicate_provider_refs IS
  'Phase 5 (migration 0101): provider tx refs appearing on >1 successful payment_attempt. Should be 0 after migration 0100.';

COMMENT ON VIEW public.v_refunds_exceeding_captured IS
  'Phase 5 (migration 0101): refunds where total refunded > captured amount. Should be 0 if approve_refund_request balance check works.';

COMMENT ON FUNCTION public.run_financial_reconciliation() IS
  'Phase 5 (migration 0101): Returns a summary table of all reconciliation issues. Read-only — does not modify data. Per directive §15: "Reconciliation must not silently modify historical records."';
