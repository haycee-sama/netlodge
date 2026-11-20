-- ============================================================================
-- Phase 2 / Migration 0085 — RLS policies for new identity tables
-- ============================================================================
-- Purpose:
--   Define row-level security policies for the two tables created in
--   migrations 0081 and 0082 (admin_action_approvals, admin_invitations),
--   and grant the appropriate access to application-facing roles.
--
-- Existing state:
--   * Both tables have RLS ENABLED (set in 0081 and 0082) but no policies.
--   * Until policies exist, every role except the table owner is denied
--     access (default-deny posture).
--
-- Access model:
--   admin_action_approvals:
--     SELECT — visible to:
--       (a) the requester (their own requests)
--       (b) the approver (their own decisions)
--       (c) any admin with admin.audit.read permission (covers all admin
--           actions for cross-cutting audit review)
--     INSERT — only service_role (server-side functions insert here)
--     UPDATE — only service_role (decisions are made through SECURITY DEFINER
--       functions; the trigger prevents mutating decided rows)
--     DELETE — denied to all (immutability is enforced by the trigger)
--
--   admin_invitations:
--     SELECT — visible to:
--       (a) the inviter (their own issued invitations)
--       (b) the invitee once they have a profile (matched by email)
--       (c) any admin with admin.audit.read
--     INSERT — only service_role (issue_admin_invitation)
--     UPDATE — only service_role (accept/revoke functions)
--     DELETE — denied to all (audit history preserved)
--
-- This migration is ADDITIVE ONLY.
-- Rollback: see 0085_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. admin_action_approvals — SELECT
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_action_approvals_select_self_or_admin
  ON public.admin_action_approvals;
CREATE POLICY admin_action_approvals_select_self_or_admin
  ON public.admin_action_approvals
  FOR SELECT
  TO authenticated
  USING (
    requester_user_id = public.self_profile_id()
    OR approver_user_id = public.self_profile_id()
    OR public.has_permission(public.self_profile_id(), 'admin.audit.read')
  );

-- ---------------------------------------------------------------------------
-- 2. admin_action_approvals — INSERT (server-side only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_action_approvals_insert_service
  ON public.admin_action_approvals;
CREATE POLICY admin_action_approvals_insert_service
  ON public.admin_action_approvals
  FOR INSERT
  TO service_role
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 3. admin_action_approvals — UPDATE (server-side only; trigger freezes
--    decided rows)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_action_approvals_update_service
  ON public.admin_action_approvals;
CREATE POLICY admin_action_approvals_update_service
  ON public.admin_action_approvals
  FOR UPDATE
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 4. admin_action_approvals — DELETE denied to all
--    (No DELETE policy means service_role still bypasses RLS, but the
--    trigger raises before any DELETE completes. For authenticated users,
--    DELETE is denied by absence of policy.)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 5. admin_invitations — SELECT
--    The invitee_email column is citext; we match against the caller's
--    profile email. The inviter sees what they sent.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_invitations_select_inviter_or_invitee_or_admin
  ON public.admin_invitations;
CREATE POLICY admin_invitations_select_inviter_or_invitee_or_admin
  ON public.admin_invitations
  FOR SELECT
  TO authenticated
  USING (
    invited_by = public.self_profile_id()
    OR invitee_profile_id = public.self_profile_id()
    OR (
      invitee_email = (
        select email from public.profiles where id = public.self_profile_id()
      )
    )
    OR public.has_permission(public.self_profile_id(), 'admin.audit.read')
  );

-- ---------------------------------------------------------------------------
-- 6. admin_invitations — INSERT/UPDATE (server-side only)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS admin_invitations_insert_service
  ON public.admin_invitations;
CREATE POLICY admin_invitations_insert_service
  ON public.admin_invitations
  FOR INSERT
  TO service_role
  WITH CHECK (true);

DROP POLICY IF EXISTS admin_invitations_update_service
  ON public.admin_invitations;
CREATE POLICY admin_invitations_update_service
  ON public.admin_invitations
  FOR UPDATE
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- 7. Grant table privileges to the application-facing roles
-- ---------------------------------------------------------------------------
-- Default privileges in the Supabase pattern already grant SELECT/INSERT/
-- UPDATE/DELETE to anon and authenticated on every new table. We must
-- REVOKE those defaults for these sensitive tables and grant only what
-- each role needs.
REVOKE ALL ON public.admin_action_approvals FROM anon, authenticated;
GRANT SELECT ON public.admin_action_approvals TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.admin_action_approvals TO service_role;

REVOKE ALL ON public.admin_invitations FROM anon, authenticated;
GRANT SELECT ON public.admin_invitations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.admin_invitations TO service_role;

-- Sequence grants are not needed because both tables use uuid_generate_v4()
-- as the default for id (no SERIAL/BIGINT identity columns).

-- ---------------------------------------------------------------------------
-- 8. Grant EXECUTE on the new SECURITY DEFINER functions to authenticated
--    (the application calls these as the requesting user)
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.issue_admin_invitation(citext, text, text, text, uuid, integer)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_admin_invitation(uuid, text, uuid)
  TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_admin_invitation(uuid, text, text, uuid)
  TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.revoke_user_permission(uuid, text, text, text, uuid)
  TO authenticated, service_role;
