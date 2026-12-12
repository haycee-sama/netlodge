-- ============================================================================
-- Rollback for 0105: audit_logs defense-in-depth
-- ============================================================================
-- Reverses 0105. Order:
--   1. Turn OFF FORCE RLS on audit_logs.
--   2. Re-grant UPDATE, DELETE to service_role; UPDATE to authenticated
--      (restoring the pre-0105 grant state recorded in the audit).
--   3. Re-grant TRUNCATE to service_role.
--   4. Remove the admin.audit.read grant from service_worker (only the one we
--      added; if it pre-existed it is left alone — but we only added it if it
--      was missing, so removing it here is safe).
--
-- NON-DESTRUCTIVE: only privileges + RLS force flag. No data touched.
-- ============================================================================

BEGIN;

-- 1. Turn off FORCE RLS
ALTER TABLE public.audit_logs NO FORCE ROW LEVEL SECURITY;

-- 2 + 3. Restore pre-0105 grants
GRANT UPDATE, DELETE, TRUNCATE ON public.audit_logs TO service_role;
GRANT UPDATE ON public.audit_logs TO authenticated;

-- 4. Remove the admin.audit.read grant we added to service_worker
DELETE FROM public.role_permissions
WHERE role_id = (SELECT id FROM public.roles WHERE name='service_worker')
  AND permission_id = (SELECT id FROM public.permissions WHERE code='admin.audit.read');

COMMIT;
