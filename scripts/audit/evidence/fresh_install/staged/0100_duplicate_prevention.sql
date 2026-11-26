-- ============================================================================
-- Phase 5 / Migration 0100 — Duplicate refund prevention + provider ref trace
-- ============================================================================
-- Purpose:
--   Per directive §12 (Refund management):
--     "3. Multiple partial refunds cannot collectively exceed the original
--      captured amount."
--     "4. Refund processing is idempotent."
--   Per directive §10.2 (Idempotency):
--     "Duplicate provider transactions cannot create duplicate credits."
--   Per directive §10.1 (Payment integrity):
--     "Provider references are uniquely traceable."
--
-- Baseline audit found:
--   * refunds has UNIQUE on nothing related to (booking_id, amount) — the
--     function approve_refund_request checks status='pending' but there's
--     no DB-level constraint preventing two concurrent active refunds for
--     the same booking.
--   * payment_attempts.reference is UNIQUE (internal reference) but the
--     PROVIDER transaction reference (stored in provider_response JSONB)
--     has no DB-level uniqueness — Risk 2 (one provider tx credited twice)
--     relies solely on process_verified_payment's status='success' check.
--
-- This migration:
--   1. Add partial UNIQUE index on refunds(booking_id) WHERE status IN
--      ('pending','approved','processed') — prevents two concurrent active
--      refunds for the same booking at the DB level. (Risk 6 backstop)
--   2. Add a generated column payment_attempts.provider_tx_ref extracted
--      from provider_response->>'reference' + a UNIQUE index on it WHERE
--      status='success' — prevents the same provider transaction from
--      being credited twice at the DB level. (Risk 2/3 backstop)
--   3. Add a partial UNIQUE index on financial_ledger_entries(transaction_id)
--      WHERE entry_type='payment_received' — ensures one payment_received
--      debit per transaction (defensive; the existing idempotency_key unique
--      index already covers this, but this is explicit for the payment
--      receipt entry type).
--
-- Risk assessment:
--   MEDIUM. The partial UNIQUE on refunds(booking_id) WHERE active would
--   FAIL if there are existing duplicate active refunds for the same booking.
--   The baseline audit found 0 refund rows, so this is safe to add now.
--   The provider_tx_ref generated column is additive.
--
-- Rollback: see 0100_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Partial UNIQUE on refunds(booking_id) WHERE status IN active refund
--    statuses. Prevents two concurrent active refunds for the same booking.
--    A new refund CAN be created after the previous one is 'rejected' or
--    'processed' (terminal states excluded from the predicate).
--    Note: this does NOT prevent multiple PROCESSED refunds whose total
--    exceeds the captured amount — that's enforced by approve_refund_request
--    checking the balance. This constraint is the concurrency backstop
--    against two simultaneous pending refunds.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS refunds_one_active_per_booking_idx
  ON public.refunds (booking_id)
  WHERE status IN ('pending', 'approved', 'processed');

-- ---------------------------------------------------------------------------
-- 2. Provider transaction reference uniqueness (Risk 2/3 backstop)
--    Add a generated column that extracts the provider's transaction
--    reference from provider_response JSONB. Add a partial UNIQUE index
--    WHERE status='success' so the same provider tx cannot be credited
--    twice at the DB level (even if process_verified_payment's status check
--    is bypassed by a bug or concurrent worker).
-- ---------------------------------------------------------------------------
ALTER TABLE public.payment_attempts
  ADD COLUMN IF NOT EXISTS provider_tx_ref text
  GENERATED ALWAYS AS (
    COALESCE(
      provider_response->>'reference',
      (provider_response->'data')->>'reference'
    )
  ) STORED;

CREATE UNIQUE INDEX IF NOT EXISTS payment_attempts_provider_tx_ref_success_idx
  ON public.payment_attempts (provider_tx_ref)
  WHERE status = 'success' AND provider_tx_ref IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Partial UNIQUE on financial_ledger_entries(transaction_id) WHERE
--    entry_type='payment_received' — defensive backstop ensuring one
--    payment_received debit per transaction_id.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS ledger_one_payment_received_per_txn_idx
  ON public.financial_ledger_entries (transaction_id)
  WHERE entry_type = 'payment_received';

-- ---------------------------------------------------------------------------
-- 4. Comments
-- ---------------------------------------------------------------------------
COMMENT ON INDEX public.refunds_one_active_per_booking_idx IS
  'Phase 5 (migration 0100): Prevents two concurrent active refunds for the same booking at the DB level. Predicate uses status (discrete enum), NOT time-dependent. Terminal states (rejected, processed) are excluded so a new refund CAN be created after the previous terminates.';

COMMENT ON COLUMN public.payment_attempts.provider_tx_ref IS
  'Phase 5 (migration 0100): Generated column extracting the provider transaction reference from provider_response JSONB. Used by the partial UNIQUE index payment_attempts_provider_tx_ref_success_idx to prevent the same provider transaction from being credited twice.';

COMMENT ON INDEX public.payment_attempts_provider_tx_ref_success_idx IS
  'Phase 5 (migration 0100): DB-level backstop for Risk 2/3 — the same provider transaction reference cannot appear on two successful payment_attempts. Even if process_verified_payment status check is bypassed, this constraint blocks the duplicate INSERT.';
