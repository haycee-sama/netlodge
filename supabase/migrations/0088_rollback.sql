-- ============================================================================
-- Phase 3 / Migration 0088 — ROLLBACK
-- ============================================================================
-- Reverses 0088_force_rls_selective.sql. Drops FORCE RLS on the 4 tables
-- and removes the service_role policies added to user_status_history.
-- ============================================================================

ALTER TABLE public.payment_methods      NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts        NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_status_history  NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_action_approvals NO FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_status_history_select_service
  ON public.user_status_history;
DROP POLICY IF EXISTS user_status_history_insert_service
  ON public.user_status_history;
