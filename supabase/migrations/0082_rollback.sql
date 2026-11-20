-- ============================================================================
-- Phase 2 / Migration 0082 — ROLLBACK
-- ============================================================================
-- Reverses 0082_admin_invitations.sql. Safe to run at any time after 0082
-- was applied; only drops objects that 0082 created.
-- ============================================================================

DROP FUNCTION IF EXISTS public.revoke_admin_invitation(uuid, text, text, uuid);
DROP FUNCTION IF EXISTS public.accept_admin_invitation(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.issue_admin_invitation(citext, text, text, text, uuid, integer);

DROP TRIGGER IF EXISTS admin_invitations_set_updated_at
  ON public.admin_invitations;

DROP TABLE IF EXISTS public.admin_invitations;

DROP TYPE IF EXISTS public.admin_invitation_status;
