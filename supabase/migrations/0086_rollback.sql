-- ============================================================================
-- Phase 3 / Migration 0086 — ROLLBACK
-- ============================================================================
-- Restores the EXECUTE grants that 0086 revoked.
--
-- WARNING: this re-introduces the least-privilege violation that 0086 fixed.
-- Only run rollback if 0086 was applied in error or if a clean re-apply is
-- planned.
-- ============================================================================

-- Re-grant EXECUTE to anon and PUBLIC on the functions 0086 revoked from.
GRANT EXECUTE ON FUNCTION public.issue_admin_invitation(p_invitee_email citext, p_role_name text, p_reason text, p_user_agent text, p_correlation_id uuid, p_expires_after_days integer)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_admin_invitation(p_invitation_id uuid, p_user_agent text, p_correlation_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_admin_invitation(p_invitation_id uuid, p_reason text, p_user_agent text, p_correlation_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.revoke_user_permission(p_target_user_id uuid, p_permission_code text, p_reason text, p_user_agent text, p_correlation_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_refund_request(p_refund_id uuid, p_reason text)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_refund_request(p_refund_id uuid, p_reason text)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_default_role_on_user_created()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_booking_cost(p_unit_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period, p_student_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_booking(p_user_id uuid, p_booking_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_conversation(p_user_id uuid, p_conversation_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_financial_record(p_user_id uuid, p_record_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_authorized_admin(p_user_id uuid, p_permission text)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_verification_case(p_case_id uuid)
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_booking_item_unit_property()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_action_approvals_no_mutate_decided()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.prevent_booking_status_history_modification()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.prevent_delete()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.prevent_update()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.prevent_ledger_modification()
  TO anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_updated_at()
  TO anon, PUBLIC;
