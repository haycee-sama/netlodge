-- ============================================================================
-- Migration 0108: Foreign-key index coverage (F-002 continued)
-- ============================================================================
-- Phase 7 §12.1 — Foreign-key indexes
--
-- PURPOSE
--   The Phase 7 performance baseline re-audited FK index coverage and found
--   54 foreign keys without a leading-column index (neither the Phase 1 count
--   of 53 nor the Phase 4 count of 56 — the live count is 54).
--
--   This migration adds indexes for the highest-value uncovered FKs:
--     - FKs on tables with non-zero row counts (delete/update workload)
--     - FKs that support ON DELETE CASCADE / SET NULL (cascade requires index
--       on the child table to avoid full scans)
--     - Hot-path FKs (bookings.cancelled_by, verification_cases.reviewed_by,
--       verification_decisions.decided_by, webhook_events.payment_attempt_id)
--
--   Indexes are NOT created for FKs on tables with 0 rows where the FK is
--   purely informational (e.g. admin_invitations.accepted_by on an empty
--   table). Those can be added later if the table grows.
--
--   All indexes use CREATE INDEX IF NOT EXISTS so the migration is idempotent.
--   CREATE INDEX CONCURRENTLY is NOT used because the Supabase migration
--   runner wraps each migration in a transaction, and CONCURRENTLY cannot run
--   inside a transaction block. The tables are small (largest is user_roles
--   at 383 rows) so a plain CREATE INDEX completes in milliseconds with no
--   perceptible lock.
--
-- NON-DESTRUCTIVE: only creates indexes. No data touched, no constraints
-- altered, no existing indexes dropped.
-- ============================================================================

BEGIN;

-- user_roles (383 rows) — assigned_by, revoked_by
CREATE INDEX IF NOT EXISTS user_roles_assigned_by_idx ON public.user_roles (assigned_by);
CREATE INDEX IF NOT EXISTS user_roles_revoked_by_idx ON public.user_roles (revoked_by);

-- role_permissions (327 rows) — permission_id (cascade target)
CREATE INDEX IF NOT EXISTS role_permissions_permission_id_idx ON public.role_permissions (permission_id);

-- student_profiles (233 rows) — university_id
CREATE INDEX IF NOT EXISTS student_profiles_university_id_idx ON public.student_profiles (university_id);

-- platform_config_versions (63 rows) — approved_by, created_by, rejected_by
CREATE INDEX IF NOT EXISTS platform_config_versions_approved_by_idx ON public.platform_config_versions (approved_by);
CREATE INDEX IF NOT EXISTS platform_config_versions_created_by_idx ON public.platform_config_versions (created_by);
CREATE INDEX IF NOT EXISTS platform_config_versions_rejected_by_idx ON public.platform_config_versions (rejected_by);

-- support_tickets (20 rows) — booking_id, escalated_by, payment_attempt_id, property_id, review_id, verification_case_id
CREATE INDEX IF NOT EXISTS support_tickets_booking_id_idx ON public.support_tickets (booking_id);
CREATE INDEX IF NOT EXISTS support_tickets_escalated_by_idx ON public.support_tickets (escalated_by);
CREATE INDEX IF NOT EXISTS support_tickets_payment_attempt_id_idx ON public.support_tickets (payment_attempt_id);
CREATE INDEX IF NOT EXISTS support_tickets_property_id_idx ON public.support_tickets (property_id);
CREATE INDEX IF NOT EXISTS support_tickets_review_id_idx ON public.support_tickets (review_id);
CREATE INDEX IF NOT EXISTS support_tickets_verification_case_id_idx ON public.support_tickets (verification_case_id);

-- ticket_status_history (20 rows) — changed_by
CREATE INDEX IF NOT EXISTS ticket_status_history_changed_by_idx ON public.ticket_status_history (changed_by);

-- bookings (11 rows, hot path) — cancelled_by
CREATE INDEX IF NOT EXISTS bookings_cancelled_by_idx ON public.bookings (cancelled_by);

-- verification_cases (hot path) — reviewed_by
CREATE INDEX IF NOT EXISTS verification_cases_reviewed_by_idx ON public.verification_cases (reviewed_by);

-- verification_decisions (Phase 6 table) — decided_by
CREATE INDEX IF NOT EXISTS verification_decisions_decided_by_idx ON public.verification_decisions (decided_by);

-- unit_images (9 rows) — uploaded_by
CREATE INDEX IF NOT EXISTS unit_images_uploaded_by_idx ON public.unit_images (uploaded_by);

-- retention_policies (Phase 6 table) — approved_by
CREATE INDEX IF NOT EXISTS retention_policies_approved_by_idx ON public.retention_policies (approved_by);

-- favourites (6 rows) — unit_id
CREATE INDEX IF NOT EXISTS favourites_unit_id_idx ON public.favourites (unit_id);

-- property_agent_assignments (6 rows) — approved_by, revoked_by
CREATE INDEX IF NOT EXISTS property_agent_assignments_approved_by_idx ON public.property_agent_assignments (approved_by);
CREATE INDEX IF NOT EXISTS property_agent_assignments_revoked_by_idx ON public.property_agent_assignments (revoked_by);

-- property_images (6 rows) — uploaded_by
CREATE INDEX IF NOT EXISTS property_images_uploaded_by_idx ON public.property_images (uploaded_by);

-- verification_documents (hot path) — uploaded_by
CREATE INDEX IF NOT EXISTS verification_documents_uploaded_by_idx ON public.verification_documents (uploaded_by);

-- webhook_events (4 rows, payment hot path) — payment_attempt_id
CREATE INDEX IF NOT EXISTS webhook_events_payment_attempt_id_idx ON public.webhook_events (payment_attempt_id);

-- user_permissions (2 rows) — granted_by, permission_id
CREATE INDEX IF NOT EXISTS user_permissions_granted_by_idx ON public.user_permissions (granted_by);
CREATE INDEX IF NOT EXISTS user_permissions_permission_id_idx ON public.user_permissions (permission_id);

-- booking_checkins / booking_checkouts (1 row each) — checked_in_by, checked_out_by
CREATE INDEX IF NOT EXISTS booking_checkins_checked_in_by_idx ON public.booking_checkins (checked_in_by);
CREATE INDEX IF NOT EXISTS booking_checkouts_checked_out_by_idx ON public.booking_checkouts (checked_out_by);

-- conversations (1 row) — booking_id (cascade target)
CREATE INDEX IF NOT EXISTS conversations_booking_id_idx ON public.conversations (booking_id);

-- security_events (Phase 6 table) — disposition_by (analyst queries)
CREATE INDEX IF NOT EXISTS security_events_disposition_by_idx ON public.security_events (disposition_by);

-- ---------------------------------------------------------------------------
-- Verification: re-audit FK coverage after this migration
-- ---------------------------------------------------------------------------
WITH fk_first_col AS (
  SELECT con.conname, cl.relname AS table_name, att.attname AS column_name
  FROM pg_constraint con
  JOIN pg_class cl ON cl.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = cl.relnamespace
  JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
  WHERE n.nspname='public' AND con.contype='f'
),
indexed_cols AS (
  SELECT DISTINCT cl.relname AS table_name, att.attname AS column_name
  FROM pg_index i
  JOIN pg_class cl ON cl.oid = i.indrelid
  JOIN pg_namespace n ON n.oid = cl.relnamespace
  JOIN pg_attribute att ON att.attrelid = cl.oid AND att.attnum = i.indkey[0]
  WHERE n.nspname='public'
)
SELECT '0108: uncovered FK count after migration' AS check,
       count(*) AS uncovered_remaining
FROM fk_first_col fc
WHERE NOT EXISTS (
  SELECT 1 FROM indexed_cols ic
  WHERE ic.table_name = fc.table_name AND ic.column_name = fc.column_name
);

COMMIT;
