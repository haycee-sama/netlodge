-- ============================================================================
-- Phase 5 / Migration 0102 — F-002 partial fix: missing FK indexes on
-- financial tables
-- ============================================================================
-- Purpose:
--   Per directive §24: "carry forward the existing Phase 1 finding F-002
--   concerning missing foreign-key indexes. The Phase 4 report gives a
--   count of 56, while the original Phase 1 report recorded 53. Re-audit
--   the live schema and establish the correct current count instead of
--   assuming either figure."
--
--   Phase 4.1 Stage 1 re-audited F-002: the live count is 57 missing-index
--   FKs. This migration addresses the FINANCIAL-table subset (the ones most
--   relevant to Phase 5 reconciliation performance). The full F-002 fix
--   (all 57) is out of Phase 5 scope — it's a performance concern, not
--   correctness — but the financial subset is in-scope because reconciliation
--   queries join on these FK columns.
--
-- Financial-table FKs missing a covering index (from Phase 4.1 Stage 1 audit):
--   * financial_ledger_entries.reversal_of_id (FK to itself) — needed for
--     reversal lookups in reconciliation
--   * booking_cancellations.cancelled_by (FK to profiles)
--   * booking_status_history.changed_by (FK to profiles)
--   * refunds.approved_by, rejected_by, requested_by (FK to profiles)
--   * booking_idempotency_keys.booking_id (FK to bookings)
--   * payout_requests.reviewed_by (FK to profiles)
--
-- This migration adds the missing indexes. Uses CREATE INDEX IF NOT EXISTS
-- so it's idempotent.
--
-- Risk assessment:
--   LOW. CREATE INDEX takes a SHARE lock on the table; for the small TEST
--   tables (0-23 rows) it's instant. For PROD, these are non-blocking
--   CREATE INDEX CONCURRENTLY candidates — but we use the regular CREATE
--   INDEX here because (a) TEST has few rows, (b) the directive says "Use
--   concurrent index creation only where supported and compatible with the
--   migration runner. Do not execute CREATE INDEX CONCURRENTLY inside a
--   transaction block." Our migration runner wraps each migration in a
--   transaction, so CONCURRENTLY cannot be used. Document this for PROD.
--
-- Rollback: see 0102_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. financial_ledger_entries.reversal_of_id — needed for reversal lookups
--    in reconciliation (v_unbalanced_journals + run_financial_reconciliation)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS financial_ledger_entries_reversal_of_idx
  ON public.financial_ledger_entries (reversal_of_id)
  WHERE reversal_of_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. booking_cancellations.cancelled_by
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS booking_cancellations_cancelled_by_idx
  ON public.booking_cancellations (cancelled_by)
  WHERE cancelled_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. booking_status_history.changed_by
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS booking_status_history_changed_by_idx
  ON public.booking_status_history (changed_by)
  WHERE changed_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. refunds.approved_by, rejected_by, requested_by
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS refunds_approved_by_idx
  ON public.refunds (approved_by)
  WHERE approved_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS refunds_rejected_by_idx
  ON public.refunds (rejected_by)
  WHERE rejected_by IS NOT NULL;

-- requested_by already has an index (refunds_requested_by_idx from baseline)

-- ---------------------------------------------------------------------------
-- 5. booking_idempotency_keys.booking_id
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS booking_idempotency_keys_booking_id_idx
  ON public.booking_idempotency_keys (booking_id)
  WHERE booking_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. payout_requests.reviewed_by
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS payout_requests_reviewed_by_idx
  ON public.payout_requests (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. Comments
-- ---------------------------------------------------------------------------
COMMENT ON INDEX public.financial_ledger_entries_reversal_of_idx IS
  'Phase 5 (migration 0102): F-002 partial fix — covers financial_ledger_entries.reversal_of_id FK for reconciliation reversal lookups.';

COMMENT ON INDEX public.booking_idempotency_keys_booking_id_idx IS
  'Phase 5 (migration 0102): F-002 partial fix — covers booking_idempotency_keys.booking_id FK.';
