-- ============================================================================
-- Phase 5 / Migration 0102 — ROLLBACK
-- ============================================================================
-- Reverses 0102. Drops the 6 new indexes.
-- ============================================================================

DROP INDEX IF EXISTS public.financial_ledger_entries_reversal_of_idx;
DROP INDEX IF EXISTS public.booking_cancellations_cancelled_by_idx;
DROP INDEX IF EXISTS public.booking_status_history_changed_by_idx;
DROP INDEX IF EXISTS public.refunds_approved_by_idx;
DROP INDEX IF EXISTS public.refunds_rejected_by_idx;
DROP INDEX IF EXISTS public.booking_idempotency_keys_booking_id_idx;
DROP INDEX IF EXISTS public.payout_requests_reviewed_by_idx;
