-- ============================================================================
-- Rollback for 0104: security_events table
-- ============================================================================
-- Reverses 0104. Order:
--   1. Drop functions (log_security_event, record_security_event_disposition,
--      security_events_no_mutate).
--   2. Drop the table (cascades its triggers + indexes + RLS policies).
--   3. Drop the two enums.
--   4. Remove the admin.security.read permission grants + the permission row.
--
-- NON-DESTRUCTIVE NOTE: dropping the table deletes any security_events rows
-- recorded since 0104 was applied. Because security_events is an investigation
-- feed (not a transactional record), this is acceptable for a clean rollback
-- in TEST. If rows exist and must be preserved, export them first.
-- ============================================================================

BEGIN;

-- 1. Functions
DROP FUNCTION IF EXISTS public.record_security_event_disposition(uuid, text, text);
DROP FUNCTION IF EXISTS public.log_security_event(
  public.security_event_category, text, public.security_event_outcome,
  public.audit_severity, uuid, text, text, uuid, inet, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.security_events_no_mutate();

-- 2. Table (cascades triggers, indexes, RLS policies)
DROP TABLE IF EXISTS public.security_events;

-- 3. Enums
DROP TYPE IF EXISTS public.security_event_outcome;
DROP TYPE IF EXISTS public.security_event_category;

-- 4. Permission + role grants
DELETE FROM public.role_permissions
WHERE permission_id IN (SELECT id FROM public.permissions WHERE code='admin.security.read');

DELETE FROM public.permissions WHERE code='admin.security.read';

COMMIT;
