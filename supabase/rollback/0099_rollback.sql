-- ============================================================================
-- Phase 5 / Migration 0099 — ROLLBACK
-- ============================================================================
-- Reverses 0099. Drops the new CHECKs + currency columns.
-- Data loss: refunds.currency and booking_financial_allocations.currency
-- values are discarded on rollback.
-- ============================================================================

-- 1. Drop refunds currency column + CHECK
ALTER TABLE public.refunds DROP CONSTRAINT IF EXISTS refunds_currency_check;
ALTER TABLE public.refunds DROP COLUMN IF EXISTS currency;

-- 2. Drop booking_financial_allocations currency column + CHECK
ALTER TABLE public.booking_financial_allocations DROP CONSTRAINT IF EXISTS booking_financial_allocations_currency_check;
ALTER TABLE public.booking_financial_allocations DROP COLUMN IF EXISTS currency;

-- 3. Drop CHECKs on existing currency columns
ALTER TABLE public.booking_cost_breakdowns DROP CONSTRAINT IF EXISTS booking_cost_breakdowns_currency_check;
ALTER TABLE public.financial_ledger_entries DROP CONSTRAINT IF EXISTS financial_ledger_entries_currency_check;
ALTER TABLE public.payout_requests DROP CONSTRAINT IF EXISTS payout_requests_currency_check;

-- 4. Drop non-negative CHECKs on ledger amounts
ALTER TABLE public.financial_ledger_entries DROP CONSTRAINT IF EXISTS financial_ledger_entries_debit_non_negative_check;
ALTER TABLE public.financial_ledger_entries DROP CONSTRAINT IF EXISTS financial_ledger_entries_credit_non_negative_check;
