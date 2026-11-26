-- ============================================================================
-- Phase 3 / Migration 0086 — Revoke anon/PUBLIC EXECUTE on SD functions
-- ============================================================================
-- Purpose:
--   Per directive §5 (Restricted database functions): "Revoke unnecessary
--   EXECUTE privileges from PUBLIC and anon. Grant execution only to intended
--   roles."
--
-- Existing state (verified by Phase 3 grants audit):
--   13 application SECURITY DEFINER functions are currently granted EXECUTE
--   to anon and/or PUBLIC (pseudo-role). While every function body enforces
--   authentication via self_profile_id() (raising if null), granting EXECUTE
--   to anon violates least-privilege — anonymous users should not be able
--   to invoke functions intended for authenticated users.
--
--   Additionally, several trigger/helper functions (prevent_delete,
--   prevent_update, prevent_ledger_modification, prevent_booking_status_
--   history_modification, set_updated_at, admin_action_approvals_no_
--   mutate_decided) are granted to anon/PUBLIC. These are trigger functions
--   and should not be directly callable by anyone — they are invoked by the
--   trigger system.
--
-- This migration is ADDITIVE ONLY:
--   * REVOKE EXECUTE from anon and PUBLIC on the listed functions
--   * GRANT EXECUTE to authenticated and service_role where the function
--     is intended for application use
--   * Does NOT modify function bodies, signatures, or owners
--   * Does NOT modify any table, RLS policy, or table-level grant
--
-- Rollback: see 0086_rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. SECURITY DEFINER application functions — REVOKE from anon and PUBLIC,
--    GRANT to authenticated and service_role
-- ---------------------------------------------------------------------------

-- issue_admin_invitation (Phase 2)
REVOKE EXECUTE ON FUNCTION public.issue_admin_invitation(p_invitee_email citext, p_role_name text, p_reason text, p_user_agent text, p_correlation_id uuid, p_expires_after_days integer)
  FROM anon, PUBLIC;
-- Already granted to authenticated + service_role in Phase 2 migration 0085;
-- the REVOKE above is the only change needed.

-- accept_admin_invitation (Phase 2)
REVOKE EXECUTE ON FUNCTION public.accept_admin_invitation(p_invitation_id uuid, p_user_agent text, p_correlation_id uuid)
  FROM anon, PUBLIC;

-- revoke_admin_invitation (Phase 2)
REVOKE EXECUTE ON FUNCTION public.revoke_admin_invitation(p_invitation_id uuid, p_reason text, p_user_agent text, p_correlation_id uuid)
  FROM anon, PUBLIC;

-- revoke_user_permission (Phase 2)
REVOKE EXECUTE ON FUNCTION public.revoke_user_permission(p_target_user_id uuid, p_permission_code text, p_reason text, p_user_agent text, p_correlation_id uuid)
  FROM anon, PUBLIC;

-- approve_refund_request (2-arg overload — legacy)
REVOKE EXECUTE ON FUNCTION public.approve_refund_request(p_refund_id uuid, p_reason text)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_refund_request(p_refund_id uuid, p_reason text)
  TO authenticated, service_role;

-- reject_refund_request (legacy)
REVOKE EXECUTE ON FUNCTION public.reject_refund_request(p_refund_id uuid, p_reason text)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_refund_request(p_refund_id uuid, p_reason text)
  TO authenticated, service_role;

-- assign_default_role_on_user_created (trigger-like; should not be callable directly)
REVOKE EXECUTE ON FUNCTION public.assign_default_role_on_user_created()
  FROM anon, PUBLIC;

-- calculate_booking_cost (read-only helper; useful to authenticated)
REVOKE EXECUTE ON FUNCTION public.calculate_booking_cost(p_unit_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period, p_student_id uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_booking_cost(p_unit_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period, p_student_id uuid)
  TO authenticated, service_role;

-- can_access_booking (predicate; useful to authenticated for UI hints)
REVOKE EXECUTE ON FUNCTION public.can_access_booking(p_user_id uuid, p_booking_id uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_booking(p_user_id uuid, p_booking_id uuid)
  TO authenticated, service_role;

-- can_access_conversation
REVOKE EXECUTE ON FUNCTION public.can_access_conversation(p_user_id uuid, p_conversation_id uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_conversation(p_user_id uuid, p_conversation_id uuid)
  TO authenticated, service_role;

-- can_access_financial_record
REVOKE EXECUTE ON FUNCTION public.can_access_financial_record(p_user_id uuid, p_record_id uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_financial_record(p_user_id uuid, p_record_id uuid)
  TO authenticated, service_role;

-- get_property_review_aggregate (read-only; useful to anon for public listings)
-- Decision: keep anon grant — public review aggregate is intentionally public.
-- (No REVOKE here; this is documented in the report.)

-- is_authorized_admin (predicate)
REVOKE EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_authorized_admin(uuid, text)
  TO authenticated, service_role;

-- submit_verification_case
REVOKE EXECUTE ON FUNCTION public.submit_verification_case(uuid)
  FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_verification_case(uuid)
  TO authenticated, service_role;

-- validate_booking_item_unit_property (trigger function — should not be callable)
REVOKE EXECUTE ON FUNCTION public.validate_booking_item_unit_property()
  FROM anon, PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Trigger / helper functions that should never be directly invoked
-- ---------------------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.admin_action_approvals_no_mutate_decided()
  FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prevent_booking_status_history_modification()
  FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prevent_delete()
  FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prevent_update()
  FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prevent_ledger_modification()
  FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_updated_at()
  FROM anon, PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Comment documenting the policy
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public.issue_admin_invitation(p_invitee_email citext, p_role_name text, p_reason text, p_user_agent text, p_correlation_id uuid, p_expires_after_days integer) IS
  'EXECUTE restricted to authenticated + service_role. Anonymous users cannot issue invitations.';
COMMENT ON FUNCTION public.accept_admin_invitation(p_invitation_id uuid, p_user_agent text, p_correlation_id uuid) IS
  'EXECUTE restricted to authenticated + service_role. Anonymous users cannot accept invitations.';
