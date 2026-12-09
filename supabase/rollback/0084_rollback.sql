-- ============================================================================
-- Phase 2 / Migration 0084 — ROLLBACK
-- ============================================================================
-- Reverses 0084_property_constraints.sql. Safe to run at any time after
-- 0084 was applied; only drops the two indexes that 0084 created.
-- ============================================================================

DROP INDEX IF EXISTS public.property_agent_assignments_one_active_per_agent_idx;
DROP INDEX IF EXISTS public.property_ownerships_one_primary_per_property_idx;
