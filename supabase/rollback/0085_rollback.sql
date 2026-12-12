-- ============================================================================
-- Phase 2 / Migration 0085 — ROLLBACK
-- ============================================================================
-- Reverses 0085_rls_and_grants.sql. Safe to run at any time after 0085 was
-- applied. Drops the policies created in 0085 and reverts the grant changes.
--
-- NOTE: rollback does NOT recreate the default Supabase grants (anon/auth
-- ALL on these tables) because the new tables should never have those
-- grants — they are sensitive admin tables.
-- ============================================================================

REVOKE EXECUTE ON FUNCTION public.revoke_user_permission(uuid, text, text, text, uuid)
  FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.revoke_admin_invitation(uuid, text, text, uuid)
  FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.accept_admin_invitation(uuid, text, uuid)
  FROM authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.issue_admin_invitation(citext, text, text, text, uuid, integer)
  FROM authenticated, service_role;

REVOKE SELECT, INSERT, UPDATE ON public.admin_invitations FROM service_role;
REVOKE SELECT ON public.admin_invitations FROM authenticated;

REVOKE SELECT, INSERT, UPDATE ON public.admin_action_approvals FROM service_role;
REVOKE SELECT ON public.admin_action_approvals FROM authenticated;

DROP POLICY IF EXISTS admin_invitations_update_service
  ON public.admin_invitations;
DROP POLICY IF EXISTS admin_invitations_insert_service
  ON public.admin_invitations;
DROP POLICY IF EXISTS admin_invitations_select_inviter_or_invitee_or_admin
  ON public.admin_invitations;

DROP POLICY IF EXISTS admin_action_approvals_update_service
  ON public.admin_action_approvals;
DROP POLICY IF EXISTS admin_action_approvals_insert_service
  ON public.admin_action_approvals;
DROP POLICY IF EXISTS admin_action_approvals_select_self_or_admin
  ON public.admin_action_approvals;
