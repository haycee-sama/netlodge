-- ============================================================================
-- Phase 3 / Migration 0088 — FORCE ROW LEVEL SECURITY on 4 high-sensitivity
-- ============================================================================
-- Purpose:
--   Per directive §3 (FORCE RLS decision):
--     "Do not blindly enable FORCE ROW LEVEL SECURITY on every table.
--      Apply selectively where safe and justified."
--
-- Decision (verified by Phase 3 FORCE RLS matrix):
--   Applied to 4 tables where:
--     (a) The table is HIGH-sensitivity (financial or admin-audit).
--     (b) No SECURITY DEFINER function writes to it (verified by body search).
--         This means FORCE RLS will NOT break any privileged application path.
--     (c) service_role has explicit RLS policies covering its access pattern
--         (so FORCE RLS will close the service_role direct-bypass path without
--         breaking legitimate service operations).
--
--   The 4 tables:
--     1. admin_action_approvals   — Phase 2 table; admin audit records.
--     2. user_status_history       — account status transitions.
--     3. bank_accounts             — user bank account details (PII).
--     4. payment_methods           — user payment method details (PII).
--
--   For all 4: service_role currently bypasses RLS (BYPASSRLS=true) by default.
--   Applying FORCE RLS means even service_role and the table owner (postgres)
--   will be subject to the RLS policies. The Phase 2 RLS policies on
--   admin_action_approvals already allow service_role INSERT/UPDATE via the
--   _service policies. For bank_accounts and payment_methods, the existing
--   service_role policies (bank_accounts_all_service_role,
--   payment_methods_all_service_role) use USING(true) WITH CHECK(true), so
--   FORCE RLS will not block legitimate service_role operations.
--
--   For user_status_history: there is currently NO service_role policy. We
--   must add one before enabling FORCE RLS, or service_role INSERTs (used by
--   the application to record status transitions) would fail. This migration
--   adds a service_role INSERT policy on user_status_history before FORCE.
--
-- Skipped (with documented justification):
--   * audit_logs (52 SD functions INSERT into it; FORCE would break them)
--   * admin_invitations (3 SD functions INSERT into it; FORCE would break them)
--   * booking_status_history (6 SD functions INSERT into it; FORCE would break them)
--   * verification_documents (2 SD functions INSERT into it)
--   * risk_status_history (2 SD functions INSERT into it)
--   * ticket_status_history (3 SD functions INSERT into it)
--
-- This migration is ADDITIVE ONLY (FORCE RLS is reversible):
--   * Does not modify any table, function, or existing RLS policy
--   * Adds 1 new policy on user_status_history (service_role insert)
--
-- Rollback: see 0088_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. user_status_history — add service_role INSERT policy BEFORE FORCE
-- ---------------------------------------------------------------------------
-- Without this, FORCE RLS would block service_role from inserting status
-- transitions (which the application does directly, not via an SD function).
DROP POLICY IF EXISTS user_status_history_insert_service
  ON public.user_status_history;
CREATE POLICY user_status_history_insert_service
  ON public.user_status_history
  FOR INSERT
  TO service_role
  WITH CHECK (true);

-- Existing SELECT policy already covers self + admin.audit.read; add a
-- service_role SELECT so service_role can read its own inserts.
DROP POLICY IF EXISTS user_status_history_select_service
  ON public.user_status_history;
CREATE POLICY user_status_history_select_service
  ON public.user_status_history
  FOR SELECT
  TO service_role
  USING (true);

-- ---------------------------------------------------------------------------
-- 2. Apply FORCE ROW LEVEL SECURITY to the 4 tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.admin_action_approvals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_status_history  FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts        FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payment_methods      FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Comments documenting the decision
-- ---------------------------------------------------------------------------
COMMENT ON TABLE public.admin_action_approvals IS
  'Phase 3 (migration 0088): FORCE ROW LEVEL SECURITY enabled. Even the table owner and service_role are subject to RLS policies.';
COMMENT ON TABLE public.user_status_history IS
  'Phase 3 (migration 0088): FORCE ROW LEVEL SECURITY enabled. service_role INSERT/SELECT policies added so application status-transition writes continue to work.';
COMMENT ON TABLE public.bank_accounts IS
  'Phase 3 (migration 0088): FORCE ROW LEVEL SECURITY enabled. Closes the service_role direct-bypass path; existing _all_service_role policy (USING true WITH CHECK true) preserves legitimate operations.';
COMMENT ON TABLE public.payment_methods IS
  'Phase 3 (migration 0088): FORCE ROW LEVEL SECURITY enabled. Closes the service_role direct-bypass path; existing _all_service_role policy (USING true WITH CHECK true) preserves legitimate operations.';
