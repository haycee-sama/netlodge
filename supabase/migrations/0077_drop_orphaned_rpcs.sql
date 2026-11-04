-- ===========================================================================
-- 0077_drop_orphaned_rpcs.sql
-- ===========================================================================
-- Removes 11 RPCs that were created in migrations 0063/0066/0070/0071
-- but are never called from any API route, webhook, cron, or TypeScript
-- file. They are dead code in the database.
--
-- Note: The journal posting RPCs (post_journal_for_*) are dropped because
-- the journal_entries table is never populated — the posting flow was
-- never wired into confirm_payment or review_refund. If journal posting
-- is needed in the future, recreate these RPCs.
-- ===========================================================================

-- Orphaned dashboard/summary RPCs (replaced by TypeScript aggregate queries)
DROP FUNCTION IF EXISTS public.get_finance_dashboard_metrics() CASCADE;
DROP FUNCTION IF EXISTS public.get_all_payouts_summary() CASCADE;

-- Orphaned payout detail RPC (replaced by direct table query in fetchPayoutById)
DROP FUNCTION IF EXISTS public.get_payout_details(uuid) CASCADE;

-- Orphaned payout approval status RPC (replaced by inline query)
DROP FUNCTION IF EXISTS public.get_payout_approval_status(uuid) CASCADE;

-- Orphaned journal posting RPCs (journal_entries table never populated)
DROP FUNCTION IF EXISTS public.post_journal_for_payment(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.post_journal_for_refund(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.post_journal_for_chargeback(uuid, text) CASCADE;
DROP FUNCTION IF EXISTS public.reverse_journal_entry(uuid, text) CASCADE;

-- Orphaned reconciliation RPC (replaced by run_reconciliation from migration 0009)
DROP FUNCTION IF EXISTS public.run_accounting_reconciliation(date, date) CASCADE;

-- Orphaned commission reversal (never called from any code path)
DROP FUNCTION IF EXISTS public.reverse_commission(uuid, text) CASCADE;

-- Orphaned bank verification RPC (replaced by inline logic in API route)
DROP FUNCTION IF EXISTS public.verify_landlord_bank_account(uuid, text) CASCADE;

NOTIFY pgrst, 'reload schema';
