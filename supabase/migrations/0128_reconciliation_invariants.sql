-- ===========================================================================
-- NetLodge — Migration 0128: Reconciliation invariants for the financial
-- lifecycle (closes audit finding FZ-13 / L-3-view).
-- ===========================================================================
-- Problem (FZ-13): v_unbalanced_journals (0101) cannot detect a MISSING
--   (zero-entry) ledger — a booking with no ledger rows has no
--   transaction_id to GROUP BY and is invisible to the
--   `HAVING sum(debit) <> sum(credit)` view. The compensating control
--   (run_financial_reconciliation's successful_payments_without_ledger_entry
--   check) exists but only inside the function — not as a queryable view.
--
-- Fix (this migration): add three detection VIEWS that surface the
--   FZ-1 / FZ-13 classes of defect as queryable invariants, and add them
--   as issue types in run_financial_reconciliation() so the existing
--   reconciliation RPC reports them. All read-only.
--
--   1. v_confirmed_bookings_without_allocation — confirmed-family bookings
--      with no booking_financial_allocations row. Should be EMPTY after
--      0126 (which wires allocation into confirmation). Defense-in-depth:
--      if 0126 ever regresses, this view surfaces it.
--   2. v_successful_payments_without_ledger — successful payment_attempts
--      with no 'payment_received' ledger entry. Should be EMPTY after 0126.
--      (Promotes the existing in-function check to a queryable view.)
--   3. v_duplicate_ledger_postings — transaction_ids posted more than once
--      for the same booking (idempotency violation). Should always be empty.
--
-- Scope: 3 views + run_financial_reconciliation() re-created with 3 new
--   issue types. No schema changes. No RLS changes. Read-only.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. v_confirmed_bookings_without_allocation
--    Confirmed-family bookings with NO booking_financial_allocations row.
--    Should be empty after 0126. Defense-in-depth invariant for FZ-1.
-- ---------------------------------------------------------------------------
create or replace view public.v_confirmed_bookings_without_allocation as
select
  b.id as booking_id,
  b.reference as booking_reference,
  b.status as booking_status,
  b.student_id,
  b.confirmed_at,
  bcb.total_kobo as booking_total
from public.bookings b
left join public.booking_financial_allocations bfa on bfa.booking_id = b.id
join public.booking_cost_breakdowns bcb on bcb.booking_id = b.id
where b.status in ('confirmed', 'checked_in', 'occupied', 'checked_out', 'completed')
  and bfa.booking_id is null;

comment on view public.v_confirmed_bookings_without_allocation is
  'Migration 0128: confirmed-family bookings with NO financial allocation. Should be empty after 0126 wires allocation into payment confirmation. Defense-in-depth invariant for FZ-1.';

-- ---------------------------------------------------------------------------
-- 2. v_successful_payments_without_ledger
--    Successful payment_attempts with NO payment_received ledger entry.
--    Should be empty after 0126. (Promotes the in-function check to a view.)
-- ---------------------------------------------------------------------------
create or replace view public.v_successful_payments_without_ledger as
select
  pa.id as payment_attempt_id,
  pa.reference as payment_reference,
  pa.booking_id,
  b.reference as booking_reference,
  pa.amount_kobo,
  pa.reconciliation_status,
  pa.provider_verified_at
from public.payment_attempts pa
join public.bookings b on b.id = pa.booking_id
where pa.status = 'success'
  and not exists (
    select 1 from public.financial_ledger_entries fle
    where fle.payment_attempt_id = pa.id
      and fle.entry_type = 'payment_received'
  );

comment on view public.v_successful_payments_without_ledger is
  'Migration 0128: successful payments with no payment_received ledger entry. Should be empty after 0126. FZ-13 invariant.';

-- ---------------------------------------------------------------------------
-- 3. v_duplicate_ledger_postings
--    More than one distinct transaction_id posted against the same booking
--    for the same entry_type (idempotency violation). Should always be empty.
-- ---------------------------------------------------------------------------
create or replace view public.v_duplicate_ledger_postings as
select
  booking_id,
  entry_type,
  count(distinct transaction_id) as distinct_transaction_count,
  array_agg(distinct transaction_id) as transaction_ids,
  sum(debit_kobo) as total_debit,
  sum(credit_kobo) as total_credit
from public.financial_ledger_entries
where reversal_of_id is null
  and booking_id is not null
group by booking_id, entry_type
having count(distinct transaction_id) > 1;

comment on view public.v_duplicate_ledger_postings is
  'Migration 0128: more than one distinct transaction_id posted against the same booking for the same entry_type (idempotency violation). Should always be empty.';

-- ---------------------------------------------------------------------------
-- 4. Re-create run_financial_reconciliation() with the 3 new issue types.
--    The existing 5 issue types are preserved unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.run_financial_reconciliation()
returns table(
  issue_type text,
  issue_count bigint,
  sample_detail jsonb
)
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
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
  -- (now backed by the view)
  return query
    select 'successful_payments_without_ledger_entry'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('payment_attempt_id', v.payment_attempt_id, 'booking_id', v.booking_id))
                     from (select payment_attempt_id, booking_id from public.v_successful_payments_without_ledger limit 5) v), '[]'::jsonb)
    from public.v_successful_payments_without_ledger v;

  -- NEW (0128): confirmed bookings without allocation
  return query
    select 'confirmed_bookings_without_allocation'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('booking_id', v.booking_id, 'reference', v.booking_reference, 'status', v.booking_status))
                     from (select booking_id, booking_reference, booking_status from public.v_confirmed_bookings_without_allocation limit 5) v), '[]'::jsonb)
    from public.v_confirmed_bookings_without_allocation v;

  -- NEW (0128): duplicate ledger postings (idempotency violation)
  return query
    select 'duplicate_ledger_postings'::text,
           count(*)::bigint,
           coalesce((select jsonb_agg(jsonb_build_object('booking_id', v.booking_id, 'entry_type', v.entry_type, 'count', v.distinct_transaction_count))
                     from (select booking_id, entry_type, distinct_transaction_count from public.v_duplicate_ledger_postings limit 5) v), '[]'::jsonb)
    from public.v_duplicate_ledger_postings v;

  return;
end;
$function$;

revoke execute on function public.run_financial_reconciliation() from anon, public;
grant execute on function public.run_financial_reconciliation() to authenticated, service_role;

-- Grant SELECT on the new views to authenticated (RLS still applies).
grant select on public.v_confirmed_bookings_without_allocation to authenticated;
grant select on public.v_successful_payments_without_ledger to authenticated;
grant select on public.v_duplicate_ledger_postings to authenticated;

comment on function public.run_financial_reconciliation() is
  'Migration 0128: now reports 7 issue types (added confirmed_bookings_without_allocation + duplicate_ledger_postings; successful_payments_without_ledger_entry now backed by a view). Read-only.';
