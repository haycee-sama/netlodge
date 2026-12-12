-- ============================================================================
-- Phase 5 / Migration 0100 — ROLLBACK
-- ============================================================================
-- Reverses 0100. Drops the partial UNIQUE indexes + the generated column.
-- ============================================================================

-- 1. Drop partial UNIQUE on refunds
DROP INDEX IF EXISTS public.refunds_one_active_per_booking_idx;

-- 2. Drop provider_tx_ref generated column (cascades the index)
ALTER TABLE public.payment_attempts DROP COLUMN IF EXISTS provider_tx_ref;

-- 3. Drop partial UNIQUE on ledger payment_received
DROP INDEX IF EXISTS public.ledger_one_payment_received_per_txn_idx;
