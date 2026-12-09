-- ============================================================================
-- Phase 2 / Migration 0081 — ROLLBACK
-- ============================================================================
-- Reverses 0081_admin_action_approvals.sql. Safe to run at any time after
-- 0081 was applied; only drops objects that 0081 created.
--
-- Rollback policy (per Phase 2 directive FIFTH.7):
--   * Drops the trigger and trigger function.
--   * Drops the table (which drops all its constraints and indexes).
--   * Leaves the two enum types in place if any row in any other table
--     references them; otherwise drops them. In this case no other table
--     references them, so they are safe to drop.
-- ============================================================================

DROP TRIGGER IF EXISTS admin_action_approvals_no_mutate_decided
  ON public.admin_action_approvals;

DROP TRIGGER IF EXISTS admin_action_approvals_set_updated_at
  ON public.admin_action_approvals;

DROP FUNCTION IF EXISTS public.admin_action_approvals_no_mutate_decided();

DROP TABLE IF EXISTS public.admin_action_approvals;

DROP TYPE IF EXISTS public.admin_approval_decision;
DROP TYPE IF EXISTS public.admin_action_category;
