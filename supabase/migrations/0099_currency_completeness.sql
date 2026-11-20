-- ============================================================================
-- Phase 5 / Migration 0099 — Currency completeness + amount CHECKs
-- ============================================================================
-- Purpose:
--   Per directive §9 (Monetary precision and currency integrity):
--     "Store the ISO currency code explicitly."
--     "Do not mix currencies in a single journal without an explicit
--      conversion model."
--
-- Baseline audit found:
--   * payment_attempts.currency has CHECK (currency = 'NGN') — good
--   * booking_cost_breakdowns.currency exists (text, no CHECK)
--   * financial_ledger_entries.currency exists (text, no CHECK)
--   * payout_requests.currency exists (text, no CHECK)
--   * refunds has NO currency column (Risk 12 partial coverage)
--   * booking_financial_allocations has NO currency column (Risk 12)
--
-- This migration:
--   1. Add refunds.currency column (text NOT NULL DEFAULT 'NGN') + CHECK
--   2. Add booking_financial_allocations.currency column + CHECK
--   3. Add CHECK (currency = 'NGN') to booking_cost_breakdowns,
--      financial_ledger_entries, payout_requests (existing data is all NGN)
--   4. Add CHECK (amount_kobo >= 0) to financial_ledger_entries.debit_kobo
--      and credit_kobo (already enforced by app but not at DB level)
--
-- Risk assessment:
--   LOW. All changes additive (new columns + new CHECKs). Existing data is
--   all NGN (verified by payment_attempts.payment_currency_check), so the
--   new CHECKs pass on existing rows. The new columns default to 'NGN'.
--
-- Rollback: see 0099_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Add refunds.currency column + CHECK
-- ---------------------------------------------------------------------------
ALTER TABLE public.refunds
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'NGN';

ALTER TABLE public.refunds
  DROP CONSTRAINT IF EXISTS refunds_currency_check;
ALTER TABLE public.refunds
  ADD CONSTRAINT refunds_currency_check CHECK (currency = 'NGN');

-- ---------------------------------------------------------------------------
-- 2. Add booking_financial_allocations.currency column + CHECK
-- ---------------------------------------------------------------------------
ALTER TABLE public.booking_financial_allocations
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'NGN';

ALTER TABLE public.booking_financial_allocations
  DROP CONSTRAINT IF EXISTS booking_financial_allocations_currency_check;
ALTER TABLE public.booking_financial_allocations
  ADD CONSTRAINT booking_financial_allocations_currency_check
  CHECK (currency = 'NGN');

-- ---------------------------------------------------------------------------
-- 3. Add CHECK (currency = 'NGN') to existing currency columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.booking_cost_breakdowns
  DROP CONSTRAINT IF EXISTS booking_cost_breakdowns_currency_check;
ALTER TABLE public.booking_cost_breakdowns
  ADD CONSTRAINT booking_cost_breakdowns_currency_check
  CHECK (currency = 'NGN');

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_currency_check;
ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_currency_check
  CHECK (currency = 'NGN');

ALTER TABLE public.payout_requests
  DROP CONSTRAINT IF EXISTS payout_requests_currency_check;
ALTER TABLE public.payout_requests
  ADD CONSTRAINT payout_requests_currency_check
  CHECK (currency = 'NGN');

-- ---------------------------------------------------------------------------
-- 4. Add non-negative CHECKs to financial_ledger_entries amounts
--    (debit_kobo and credit_kobo are already NOT NULL; add >= 0 CHECK)
-- ---------------------------------------------------------------------------
ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_debit_non_negative_check;
ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_debit_non_negative_check
  CHECK (debit_kobo >= 0);

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_credit_non_negative_check;
ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_credit_non_negative_check
  CHECK (credit_kobo >= 0);

-- ---------------------------------------------------------------------------
-- 5. Comments
-- ---------------------------------------------------------------------------
COMMENT ON COLUMN public.refunds.currency IS
  'Phase 5 (migration 0099): ISO currency code for the refund amount. Currently constrained to NGN (single-currency system).';

COMMENT ON COLUMN public.booking_financial_allocations.currency IS
  'Phase 5 (migration 0099): ISO currency code for the allocation amounts. Currently constrained to NGN.';
