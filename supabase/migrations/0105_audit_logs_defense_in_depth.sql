-- ============================================================================
-- Migration 0105: audit_logs defense-in-depth (REVOKE + FORCE RLS)
-- ============================================================================
-- Phase 6 §6 — Audit trails (immutability hardening)
--
-- PURPOSE
--   The audit found audit_logs immutability relies SOLELY on triggers:
--     - audit_logs_no_delete / audit_logs_no_update raise for all roles.
--   But the underlying GRANTs are broader than the policy implies:
--     - authenticated: INSERT, SELECT, UPDATE  (UPDATE should not be granted)
--     - postgres:      all (acceptable — superuser)
--     - service_role:  all (acceptable for the trusted worker, but UPDATE/DELETE
--                       should still be revoked as defence-in-depth)
--
--   This migration adds the missing defence-in-depth layer:
--     1. REVOKE UPDATE, DELETE from authenticated + service_role on audit_logs.
--     2. Keep INSERT (authenticated inserts via log_audit_event which is
--        SECURITY DEFINER; service_role inserts directly).
--     3. Keep SELECT (authenticated sees own rows via RLS; admins see all).
--     4. ENABLE FORCE ROW LEVEL SECURITY so the table owner and service_role
--        are also subject to the SELECT policy (no blanket read bypass).
--
--   The existing BEFORE UPDATE/DELETE triggers remain as the primary control;
--   REVOKE + FORCE RLS is the secondary layer so a future dropped trigger does
--   not silently re-enable mutation.
--
-- TRUST BOUNDARY NOTE
--   FORCE RLS on audit_logs means service_role SELECTs are now restricted to
--   the audit_logs_select_admin policy (admin.audit.read OR own row).
--   service_role workers that previously relied on reading ALL audit rows must
--   now hold admin.audit.read via a role grant. If a worker needs full audit
--   read, grant the permission to service_worker role. This is intentional:
--   least privilege.
--
-- NON-DESTRUCTIVE: no data is changed. Only privileges + RLS force flag.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. REVOKE UPDATE and DELETE from authenticated and service_role
-- ---------------------------------------------------------------------------
-- The triggers already block these, but revoking the privilege is the
-- defence-in-depth layer. INSERT remains (needed by log_audit_event SECURITY
-- DEFINER + direct service writes). SELECT remains (gated by RLS policy).
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;
REVOKE UPDATE, DELETE ON public.audit_logs FROM service_role;

-- TRUNCATE is also destructive and never needed by app/worker roles.
REVOKE TRUNCATE ON public.audit_logs FROM service_role;

-- ---------------------------------------------------------------------------
-- 2. FORCE Row Level Security
-- ---------------------------------------------------------------------------
-- Makes the table owner and service_role subject to RLS policies. The owner
-- (postgres) is always exempt (PostgreSQL rule), but service_role is not.
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Ensure service_worker role can still read audit rows it needs
-- ---------------------------------------------------------------------------
-- service_worker is the legitimate worker role. After FORCE RLS, its SELECT
-- on audit_logs is gated by audit_logs_select_admin (requires admin.audit.read
-- OR own row). Grant admin.audit.read to service_worker so reconciliation /
-- reporting workers keep functioning.
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r, public.permissions p
WHERE p.code = 'admin.audit.read'
  AND r.name = 'service_worker'
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

-- ---------------------------------------------------------------------------
-- Verification queries
-- ---------------------------------------------------------------------------
SELECT '0105: authenticated has no UPDATE on audit_logs' AS check,
       NOT EXISTS(SELECT 1 FROM information_schema.role_table_grants
                  WHERE table_schema='public' AND table_name='audit_logs'
                    AND grantee='authenticated' AND privilege_type='UPDATE') AS ok;

SELECT '0105: authenticated has no DELETE on audit_logs' AS check,
       NOT EXISTS(SELECT 1 FROM information_schema.role_table_grants
                  WHERE table_schema='public' AND table_name='audit_logs'
                    AND grantee='authenticated' AND privilege_type='DELETE') AS ok;

SELECT '0105: service_role has no UPDATE on audit_logs' AS check,
       NOT EXISTS(SELECT 1 FROM information_schema.role_table_grants
                  WHERE table_schema='public' AND table_name='audit_logs'
                    AND grantee='service_role' AND privilege_type='UPDATE') AS ok;

SELECT '0105: service_role has no DELETE on audit_logs' AS check,
       NOT EXISTS(SELECT 1 FROM information_schema.role_table_grants
                  WHERE table_schema='public' AND table_name='audit_logs'
                    AND grantee='service_role' AND privilege_type='DELETE') AS ok;

SELECT '0105: FORCE RLS on audit_logs' AS check,
       relforcerowsecurity AS ok
FROM pg_class WHERE relname='audit_logs';

SELECT '0105: audit triggers still present' AS check,
       (EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='audit_logs_no_update')
        AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='audit_logs_no_delete')) AS ok;

SELECT '0105: service_worker has admin.audit.read' AS check,
       EXISTS(SELECT 1 FROM public.role_permissions rp
              JOIN public.roles r ON r.id=rp.role_id
              JOIN public.permissions p ON p.id=rp.permission_id
              WHERE r.name='service_worker' AND p.code='admin.audit.read') AS ok;

COMMIT;
