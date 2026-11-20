-- ============================================================================
-- Phase 5 / Migration 0101 — ROLLBACK
-- ============================================================================
-- Reverses 0101. Drops the 4 views + the reconciliation function.
-- ============================================================================

DROP VIEW IF EXISTS public.v_financial_reconciliation_summary;
DROP VIEW IF EXISTS public.v_unbalanced_journals;
DROP VIEW IF EXISTS public.v_duplicate_provider_refs;
DROP VIEW IF EXISTS public.v_refunds_exceeding_captured;
DROP FUNCTION IF EXISTS public.run_financial_reconciliation() CASCADE;
