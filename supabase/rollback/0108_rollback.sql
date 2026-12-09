-- ============================================================================
-- Rollback for 0108: Foreign-key index coverage
-- ============================================================================
-- Drops the 27 indexes created by 0108. Non-destructive: dropping an index
-- only removes the access path, never the data. All indexes were IF NOT EXISTS
-- so DROP IF EXISTS is the safe inverse.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS public.user_roles_assigned_by_idx;
DROP INDEX IF EXISTS public.user_roles_revoked_by_idx;
DROP INDEX IF EXISTS public.role_permissions_permission_id_idx;
DROP INDEX IF EXISTS public.student_profiles_university_id_idx;
DROP INDEX IF EXISTS public.platform_config_versions_approved_by_idx;
DROP INDEX IF EXISTS public.platform_config_versions_created_by_idx;
DROP INDEX IF EXISTS public.platform_config_versions_rejected_by_idx;
DROP INDEX IF EXISTS public.support_tickets_booking_id_idx;
DROP INDEX IF EXISTS public.support_tickets_escalated_by_idx;
DROP INDEX IF EXISTS public.support_tickets_payment_attempt_id_idx;
DROP INDEX IF EXISTS public.support_tickets_property_id_idx;
DROP INDEX IF EXISTS public.support_tickets_review_id_idx;
DROP INDEX IF EXISTS public.support_tickets_verification_case_id_idx;
DROP INDEX IF EXISTS public.ticket_status_history_changed_by_idx;
DROP INDEX IF EXISTS public.bookings_cancelled_by_idx;
DROP INDEX IF EXISTS public.verification_cases_reviewed_by_idx;
DROP INDEX IF EXISTS public.verification_decisions_decided_by_idx;
DROP INDEX IF EXISTS public.unit_images_uploaded_by_idx;
DROP INDEX IF EXISTS public.retention_policies_approved_by_idx;
DROP INDEX IF EXISTS public.favourites_unit_id_idx;
DROP INDEX IF EXISTS public.property_agent_assignments_approved_by_idx;
DROP INDEX IF EXISTS public.property_agent_assignments_revoked_by_idx;
DROP INDEX IF EXISTS public.property_images_uploaded_by_idx;
DROP INDEX IF EXISTS public.verification_documents_uploaded_by_idx;
DROP INDEX IF EXISTS public.webhook_events_payment_attempt_id_idx;
DROP INDEX IF EXISTS public.user_permissions_granted_by_idx;
DROP INDEX IF EXISTS public.user_permissions_permission_id_idx;
DROP INDEX IF EXISTS public.booking_checkins_checked_in_by_idx;
DROP INDEX IF EXISTS public.booking_checkouts_checked_out_by_idx;
DROP INDEX IF EXISTS public.conversations_booking_id_idx;
DROP INDEX IF EXISTS public.security_events_disposition_by_idx;

COMMIT;
