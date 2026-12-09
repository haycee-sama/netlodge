-- ============================================================================
-- Phase 3 — Database Security Test Suite (v3)
-- ============================================================================
-- Tests cover (per directive §9):
--   A. Anonymous access (10 tests)
--   B. Authenticated user isolation (8 tests)
--   C. Privilege escalation (8 tests)
--   D. Financial and administrative isolation (8 tests)
--   E. Storage (6 tests)
--   F. Privileged-role tests (6 tests)
--
-- Approach: every test is a single SELECT that returns a "result" column
-- containing "PASS — ..." or "FAIL — ...". Tests use catalog introspection
-- (information_schema, pg_policy, pg_constraint) to verify security
-- properties WITHOUT needing to actually SET ROLE to anon (which would
-- require grant-management gymnastics for temp tables).
-- ============================================================================

-- A1: anon has NO SELECT on profiles
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no SELECT on profiles'
            ELSE 'FAIL — anon has SELECT on profiles' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='profiles' AND grantee='anon' AND privilege_type='SELECT';

-- A2: anon has NO SELECT on bank_accounts
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no SELECT on bank_accounts'
            ELSE 'FAIL — anon has SELECT on bank_accounts' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='bank_accounts' AND grantee='anon' AND privilege_type='SELECT';

-- A3: anon has NO SELECT on payment_methods
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no SELECT on payment_methods'
            ELSE 'FAIL — anon has SELECT on payment_methods' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='payment_methods' AND grantee='anon' AND privilege_type='SELECT';

-- A4: anon has NO SELECT on refunds
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no SELECT on refunds'
            ELSE 'FAIL — anon has SELECT on refunds' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='refunds' AND grantee='anon' AND privilege_type='SELECT';

-- A5: anon has NO INSERT on bank_accounts
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no INSERT on bank_accounts'
            ELSE 'FAIL — anon has INSERT on bank_accounts' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='bank_accounts' AND grantee='anon' AND privilege_type='INSERT';

-- A6: anon has NO EXECUTE on issue_admin_invitation
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no EXECUTE on issue_admin_invitation'
            ELSE 'FAIL — anon has EXECUTE on issue_admin_invitation' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace, lateral aclexplode(p.proacl) acl
WHERE n.nspname='public' AND p.proname='issue_admin_invitation'
  AND (acl.grantee = (SELECT oid FROM pg_roles WHERE rolname='anon') OR acl.grantee = 0);

-- A7: anon has NO EXECUTE on accept_admin_invitation
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no EXECUTE on accept_admin_invitation'
            ELSE 'FAIL — anon has EXECUTE on accept_admin_invitation' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace, lateral aclexplode(p.proacl) acl
WHERE n.nspname='public' AND p.proname='accept_admin_invitation'
  AND (acl.grantee = (SELECT oid FROM pg_roles WHERE rolname='anon') OR acl.grantee = 0);

-- A8: anon has NO TRUNCATE on any public table
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no TRUNCATE on any public table'
            ELSE 'FAIL — anon has TRUNCATE on ' || count(*) || ' tables: ' ||
                 string_agg(table_name, ', ') END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee='anon' AND privilege_type='TRUNCATE';

-- A9: anon CAN SELECT permissions catalogue (intentionally public)
SELECT CASE WHEN count(*) > 0 THEN 'PASS — anon can SELECT permissions catalogue'
            ELSE 'FAIL — anon cannot SELECT permissions' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='permissions' AND grantee='anon' AND privilege_type='SELECT';

-- A10: anon has NO SELECT on admin_action_approvals
SELECT CASE WHEN count(*) = 0 THEN 'PASS — anon has no SELECT on admin_action_approvals'
            ELSE 'FAIL — anon has SELECT on admin_action_approvals' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='admin_action_approvals' AND grantee='anon' AND privilege_type='SELECT';

-- ============================================================================
-- B. AUTHENTICATED USER ISOLATION (8 tests)
-- ============================================================================

-- B1: profiles SELECT policy uses self_profile_id() (self-scoping)
SELECT CASE WHEN count(*) > 0 THEN 'PASS — profiles SELECT policy self-scopes via self_profile_id()'
            ELSE 'FAIL — profiles SELECT does not self-scope' END AS result
FROM pg_policy p
JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='profiles' AND p.polcmd IN ('r','*')
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%self_profile_id()%';

-- B2: authenticated has NO TRUNCATE on any public table
SELECT CASE WHEN count(*) = 0 THEN 'PASS — authenticated has no TRUNCATE on any table'
            ELSE 'FAIL — authenticated has TRUNCATE on ' || count(*) || ' tables' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee='authenticated' AND privilege_type='TRUNCATE';

-- B3: authenticated has NO TRIGGER on any public table
SELECT CASE WHEN count(*) = 0 THEN 'PASS — authenticated has no TRIGGER privilege'
            ELSE 'FAIL — authenticated has TRIGGER on ' || count(*) || ' tables' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee='authenticated' AND privilege_type='TRIGGER';

-- B4: authenticated has NO REFERENCES on any public table
SELECT CASE WHEN count(*) = 0 THEN 'PASS — authenticated has no REFERENCES privilege'
            ELSE 'FAIL — authenticated has REFERENCES on ' || count(*) || ' tables' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee='authenticated' AND privilege_type='REFERENCES';

-- B5: bank_accounts self-scopes by user_id
SELECT CASE WHEN count(*) > 0 THEN 'PASS — bank_accounts self-scopes by user_id'
            ELSE 'FAIL — bank_accounts does not self-scope' END AS result
FROM pg_policy p
JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='bank_accounts' AND p.polcmd IN ('r','*')
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%user_id = self_profile_id()%';

-- B6: has_role function exists
SELECT CASE WHEN count(*) > 0 THEN 'PASS — has_role function exists'
            ELSE 'FAIL — has_role function missing' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='has_role';

-- B7: owns_property function exists
SELECT CASE WHEN count(*) > 0 THEN 'PASS — owns_property function exists'
            ELSE 'FAIL — owns_property function missing' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='owns_property';

-- B8: has_active_assignment function exists
SELECT CASE WHEN count(*) > 0 THEN 'PASS — has_active_assignment function exists'
            ELSE 'FAIL — has_active_assignment function missing' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='has_active_assignment';

-- ============================================================================
-- C. PRIVILEGE ESCALATION (8 tests)
-- ============================================================================

-- C1: assign_role prevents self-assignment
SELECT CASE WHEN count(*) > 0 THEN 'PASS — assign_role body prevents self-assignment'
            ELSE 'FAIL — self-assignment prevention missing' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='assign_role'
  AND pg_get_functiondef(p.oid) ~* 'cannot assign a role to yourself';

-- C2: revoke_role prevents self-revocation
SELECT CASE WHEN count(*) > 0 THEN 'PASS — revoke_role body prevents self-revocation'
            ELSE 'FAIL — self-revocation prevention missing' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='revoke_role'
  AND pg_get_functiondef(p.oid) ~* 'cannot revoke your own role';

-- C3: issue_admin_invitation prevents self-invitation
SELECT CASE WHEN count(*) > 0 THEN 'PASS — issue_admin_invitation prevents self-invitation'
            ELSE 'FAIL — self-invitation not prevented' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='issue_admin_invitation'
  AND pg_get_functiondef(p.oid) ~* 'cannot invite yourself';

-- C4: get_user_balance enforces caller-identity check
SELECT CASE WHEN count(*) > 0 THEN 'PASS — get_user_balance enforces caller-identity check'
            ELSE 'FAIL — get_user_balance lacks caller-identity check' END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='get_user_balance'
  AND pg_get_functiondef(p.oid) LIKE '%Not authorized to view this user%';

-- C5: admin_action_approvals CHECK enforces approver <> requester
SELECT CASE WHEN count(*) > 0 THEN 'PASS — separation-of-duties CHECK exists'
            ELSE 'FAIL — no DB-level separation-of-duties' END AS result
FROM pg_constraint k
JOIN pg_class c ON c.oid=k.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='admin_action_approvals'
  AND k.contype='c' AND k.conname='admin_action_approvals_approver_not_requester_check';

-- C6: admin_action_approvals decided rows are immutable
SELECT CASE WHEN count(*) > 0 THEN 'PASS — immutability trigger exists'
            ELSE 'FAIL — decided rows can be mutated' END AS result
FROM pg_trigger t
JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='admin_action_approvals'
  AND t.tgname='admin_action_approvals_no_mutate_decided';

-- C7: All SECURITY DEFINER functions have search_path pinned
SELECT CASE WHEN count(*) = 0 THEN 'PASS — all SD functions have search_path pinned'
            ELSE 'FAIL — ' || count(*) || ' SD functions unpinned: ' ||
                 string_agg(p.proname, ', ') END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
  AND (p.proconfig IS NULL
       OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%'));

-- C8: The only reviewed SECURITY DEFINER dynamic-SQL exception is the
-- retention dry-run. Its table/predicate inputs are writable only by
-- service_role and its function rejects malformed identifiers/comments.
WITH dynamic_sd AS (
  SELECT p.proname, pg_get_functiondef(p.oid) AS definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.prosecdef
    AND pg_get_functiondef(p.oid) ~* '\\mEXECUTE\\s'::text
)
SELECT CASE
  WHEN count(*) = 1
   AND bool_and(proname = 'run_retention_dry_run'
     AND definition LIKE '%r.target_table !~%'
     AND definition LIKE '%r.eligibility_predicate ~%')
  THEN 'PASS — only the reviewed, service-role-configured retention dry-run uses dynamic SQL'
  ELSE 'FAIL — unexpected SECURITY DEFINER dynamic SQL: ' || COALESCE(string_agg(proname, ', '), 'none')
END AS result
FROM dynamic_sd;

-- ============================================================================
-- D. FINANCIAL AND ADMINISTRATIVE ISOLATION (8 tests)
-- ============================================================================

-- D1: payout_requests self-scopes
SELECT CASE WHEN count(*) > 0 THEN 'PASS — payout_requests self-scopes'
            ELSE 'FAIL — payout_requests lacks self-scoping' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='payout_requests'
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%request_user_id = self_profile_id()%';

-- D2: refunds self-scopes
SELECT CASE WHEN count(*) > 0 THEN 'PASS — refunds self-scopes'
            ELSE 'FAIL — refunds lacks self-scoping' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='refunds'
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%self_profile_id()%';

-- D3: financial_ledger_entries self-scopes
SELECT CASE WHEN count(*) > 0 THEN 'PASS — financial_ledger_entries self-scopes'
            ELSE 'FAIL — lacks self-scoping' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='financial_ledger_entries'
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%self_profile_id()%';

-- D4: audit_logs only self or admin.audit.read
SELECT CASE WHEN count(*) > 0 THEN 'PASS — audit_logs policy enforces self + admin.audit.read'
            ELSE 'FAIL — audit_logs policy too broad' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='audit_logs'
  AND pg_get_expr(p.polqual, p.polrelid) LIKE '%admin.audit.read%';

-- D5: admin_action_approvals enforces FORCE RLS
SELECT CASE WHEN count(*) > 0 THEN 'PASS — admin_action_approvals has FORCE RLS'
            ELSE 'FAIL — FORCE RLS not applied' END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='admin_action_approvals' AND c.relforcerowsecurity;

-- D6: bank_accounts enforces FORCE RLS
SELECT CASE WHEN count(*) > 0 THEN 'PASS — bank_accounts has FORCE RLS'
            ELSE 'FAIL — FORCE RLS not applied' END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='bank_accounts' AND c.relforcerowsecurity;

-- D7: payment_methods enforces FORCE RLS
SELECT CASE WHEN count(*) > 0 THEN 'PASS — payment_methods has FORCE RLS'
            ELSE 'FAIL — FORCE RLS not applied' END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='payment_methods' AND c.relforcerowsecurity;

-- D8: user_status_history enforces FORCE RLS
SELECT CASE WHEN count(*) > 0 THEN 'PASS — user_status_history has FORCE RLS'
            ELSE 'FAIL — FORCE RLS not applied' END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='user_status_history' AND c.relforcerowsecurity;

-- ============================================================================
-- E. STORAGE (6 tests)
-- ============================================================================

SELECT CASE WHEN file_size_limit IS NOT NULL THEN 'PASS — avatars file_size_limit set'
            ELSE 'FAIL — avatars file_size_limit is null' END AS result
FROM storage.buckets WHERE id = 'avatars';

SELECT CASE WHEN allowed_mime_types IS NOT NULL THEN 'PASS — avatars MIME filter set'
            ELSE 'FAIL — avatars MIME filter is null' END AS result
FROM storage.buckets WHERE id = 'avatars';

SELECT CASE WHEN file_size_limit IS NOT NULL THEN 'PASS — message-attachments file_size_limit set'
            ELSE 'FAIL — message-attachments file_size_limit is null' END AS result
FROM storage.buckets WHERE id = 'message-attachments';

SELECT CASE WHEN allowed_mime_types IS NOT NULL THEN 'PASS — message-attachments MIME filter set'
            ELSE 'FAIL — message-attachments MIME filter is null' END AS result
FROM storage.buckets WHERE id = 'message-attachments';

SELECT CASE WHEN count(*) > 0 THEN 'PASS — verification-evidence policy self-scopes'
            ELSE 'FAIL — verification-evidence policy too broad' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='storage' AND c.relname='objects'
  AND p.polname = 'verification_evidence_read_applicant_or_officer';

SELECT CASE WHEN count(*) > 0 THEN 'PASS — avatars INSERT policy self-scopes by foldername'
            ELSE 'FAIL — avatars INSERT too broad' END AS result
FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='storage' AND c.relname='objects'
  AND p.polname = 'avatars_insert_owner';

-- ============================================================================
-- F. PRIVILEGED-ROLE TESTS (6 tests)
-- ============================================================================

SELECT CASE WHEN rolbypassrls THEN 'PASS — service_role has BYPASSRLS (by design)'
            ELSE 'FAIL — service_role lacks BYPASSRLS' END AS result
FROM pg_roles WHERE rolname = 'service_role';

SELECT CASE WHEN NOT rolbypassrls THEN 'PASS — anon does not have BYPASSRLS'
            ELSE 'FAIL — anon has BYPASSRLS' END AS result
FROM pg_roles WHERE rolname = 'anon';

SELECT CASE WHEN NOT rolbypassrls THEN 'PASS — authenticated does not have BYPASSRLS'
            ELSE 'FAIL — authenticated has BYPASSRLS' END AS result
FROM pg_roles WHERE rolname = 'authenticated';

-- F4: service_role still has SELECT on profiles (legitimate operations)
SELECT CASE WHEN count(*) > 0 THEN 'PASS — service_role has SELECT on profiles'
            ELSE 'FAIL — service_role lacks SELECT on profiles' END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='profiles' AND grantee='service_role' AND privilege_type='SELECT';

-- F5: 5 Phase 3 migrations recorded
SELECT CASE WHEN count(*) = 5 THEN 'PASS — 5 Phase 3 migrations recorded'
            ELSE 'FAIL — expected 5, found ' || count(*) END AS result
FROM supabase_migrations.schema_migrations
WHERE version IN ('0086_revoke_anon_function_execute','0087_revoke_destructive_privs',
                  '0088_force_rls_selective','0089_storage_bucket_hardening',
                  '0090_fix_get_user_balance');

-- F6: Phase 2 migrations intact
SELECT CASE WHEN count(*) = 5 THEN 'PASS — Phase 2 migrations intact'
            ELSE 'FAIL — Phase 2 ledger missing entries' END AS result
FROM supabase_migrations.schema_migrations
WHERE version IN ('0081_admin_action_approvals','0082_admin_invitations',
                  '0083_user_permissions_hardening','0084_property_constraints',
                  '0085_rls_and_grants');


-- ============================================================================
-- G. AGENT PROPERTY-SCOPED DELEGATION (12 tests)
-- ============================================================================
-- These checks protect the single-Agent-role model. They are catalog checks;
-- positive/negative HTTP tests still require representative TEST fixtures.

-- G1: Delegation ledger exists with RLS enabled and forced.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — Agent delegation ledger has forced RLS'
            ELSE 'FAIL — Agent delegation ledger missing or RLS not forced' END AS result
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'property_agent_assignment_permissions'
  AND c.relrowsecurity
  AND c.relforcerowsecurity;

-- G2: No separate Manager role exists.
SELECT CASE WHEN count(*) = 0 THEN 'PASS — no Manager or property_manager role'
            ELSE 'FAIL — legacy Manager role remains in role catalogue' END AS result
FROM public.roles
WHERE lower(name) IN ('manager', 'property_manager');

-- G3: Agent has no role-wide grants for delegated management capabilities.
SELECT CASE WHEN count(*) = 0 THEN 'PASS — delegated management is not globally granted to Agent'
            ELSE 'FAIL — Agent has ' || count(*) || ' global management grants' END AS result
FROM public.role_permissions rp
JOIN public.roles r ON r.id = rp.role_id
JOIN public.permissions p ON p.id = rp.permission_id
WHERE r.name = 'agent'
  AND p.code IN (
    'agent.properties.update_assigned',
    'agent.properties.media.manage_assigned',
    'agent.units.manage_assigned',
    'agent.maintenance.read_assigned',
    'agent.maintenance.create_assigned',
    'agent.maintenance.assign_assigned',
    'agent.maintenance.update_assigned',
    'agent.inspections.read_assigned',
    'agent.inspections.schedule_assigned',
    'agent.inspections.perform_assigned',
    'agent.inspections.verify_assigned',
    'agent.tenants.read_assigned',
    'agent.tenants.coordinate_assigned',
    'agent.tenants.complaints.manage_assigned',
    'agent.bookings.coordinate_assigned',
    'agent.team.read_assigned',
    'agent.team.assign_tasks_assigned',
    'agent.operations.reports.read_assigned'
  );

-- G4: Delegated authorization is SECURITY INVOKER and unavailable to anon.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — delegated authorization is invoker-only'
            ELSE 'FAIL — delegated authorization function exposure is incorrect' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'has_agent_assignment_permission'
  AND NOT p.prosecdef
  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  AND has_function_privilege('authenticated', p.oid, 'EXECUTE');

-- G5: Permission replacement RPC is SECURITY INVOKER and unavailable to anon.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — delegated permission RPC is invoker-only'
            ELSE 'FAIL — delegated permission RPC exposure is incorrect' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'replace_agent_assignment_permissions'
  AND NOT p.prosecdef
  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  AND has_function_privilege('authenticated', p.oid, 'EXECUTE');

-- G6: Grant history is guarded by insert and immutable-revocation triggers.
SELECT CASE WHEN count(DISTINCT t.tgname) = 2 THEN 'PASS — grant history has both integrity triggers'
            ELSE 'FAIL — grant history integrity trigger missing' END AS result
FROM pg_trigger t
WHERE t.tgrelid = 'public.property_agent_assignment_permissions'::regclass
  AND NOT t.tgisinternal
  AND t.tgname IN (
    'guard_agent_assignment_permission_insert',
    'guard_agent_assignment_permission_update'
  );

-- G7: No broad legacy assignment helper authorizes writes to property operations.
SELECT CASE WHEN count(*) = 0 THEN 'PASS — no broad assignment helper in operational write policies'
            ELSE 'FAIL — broad assignment helper remains in ' || count(*) || ' write policies' END AS result
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'properties', 'units', 'property_facilities', 'property_images',
    'unit_facilities', 'unit_images'
  )
  AND cmd <> 'SELECT'
  AND concat_ws(' ', qual, with_check) ~* '(has_active_assignment|has_assignment_with_scope|can_manage_property)';

-- G8: Property and unit writes require ownership, operations authority or
-- the exact delegated permission (not assignment scope alone).
SELECT CASE WHEN count(*) = 3 THEN 'PASS — property/unit write policies use explicit authorization'
            ELSE 'FAIL — expected 3 property/unit write policies, found ' || count(*) END AS result
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    (tablename = 'properties' AND policyname = 'properties_update_owner_or_agent')
    OR (tablename = 'units' AND policyname IN ('units_insert_owner_or_agent', 'units_update_owner_or_agent'))
  )
  AND concat_ws(' ', qual, with_check) LIKE '%has_agent_assignment_permission%';

-- G9: Legacy Supabase property image buckets do not grant direct Agent writes.
SELECT CASE WHEN count(*) = 0 THEN 'PASS — legacy storage writes remain owner-scoped'
            ELSE 'FAIL — Agent delegation bypasses legacy storage policy' END AS result
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  AND roles::text LIKE '%authenticated%'
  AND concat_ws(' ', qual, with_check) LIKE '%has_agent_assignment_permission%';

-- G10: Booking check-in/out transactions recheck delegated authority in SQL.
SELECT CASE WHEN count(*) = 2 THEN 'PASS — check-in/out RPCs recheck delegated authority'
            ELSE 'FAIL — booking transaction RPC authorization is incomplete' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('landlord_check_in', 'landlord_check_out')
  AND pg_get_functiondef(p.oid) LIKE '%agent.bookings.coordinate_assigned%';

-- G11: The delegation RPC does not expose financial, ownership-transfer,
-- verification-approval or platform-administration permissions.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — delegation allowlist excludes protected authority'
            ELSE 'FAIL — delegation allowlist contains a protected capability' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'replace_agent_assignment_permissions'
  AND pg_get_functiondef(p.oid) !~* '(payout|refund|ownership_transfer|verification\\.approve|admin\\.)';

-- G12: The update trigger permits only one-way revocation and preserves
-- grantor, permission, assignment, id and creation timestamp.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — grant updates are immutable except revocation'
            ELSE 'FAIL — grant history update trigger is missing or weakened' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'guard_agent_assignment_permission_update'
  AND pg_get_functiondef(p.oid) LIKE '%OLD.revoked_at IS NOT NULL%'
  AND pg_get_functiondef(p.oid) LIKE '%Assignment permission grants are immutable%';


-- G13: Current-owner assignment guard lives in the non-exposed private schema.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — private current-owner guard has restricted execution'
            ELSE 'FAIL — private current-owner guard execution privileges are incorrect' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname = 'agent_assignment_is_current'
  AND p.prosecdef
  AND p.proconfig IS NOT NULL
  AND EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%')
  AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
  AND has_function_privilege('authenticated', p.oid, 'EXECUTE');

-- G14: A delegated grant is current only while its grantor remains a
-- current owner of the same property.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — delegated authority is bound to current ownership'
            ELSE 'FAIL — ownership-change guard does not bind grantor to ownership' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'private'
  AND p.proname = 'agent_assignment_is_current'
  AND pg_get_functiondef(p.oid) LIKE '%JOIN public.property_ownerships po%'
  AND pg_get_functiondef(p.oid) LIKE '%po.landlord_user_id = p_grantor_user_id%'
  AND pg_get_functiondef(p.oid) LIKE '%a.property_id = p_property_id%';

-- G15: The SECURITY INVOKER permission predicate calls the current-owner guard.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — delegated permission checks include current ownership'
            ELSE 'FAIL — delegated permission predicate omits current ownership' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'has_agent_assignment_permission'
  AND NOT p.prosecdef
  AND pg_get_functiondef(p.oid) LIKE '%agent_assignment_is_current%';

-- G16: Revocation is authorized by current property ownership, not the
-- historical landlord_user_id on the assignment.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — current owner can revoke historical assignments'
            ELSE 'FAIL — revocation still relies on historical landlord identity' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'revoke_property_agent_assignment'
  AND pg_get_functiondef(p.oid) LIKE '%owns_property(v_actor, property_id)%'
  AND pg_get_functiondef(p.oid) NOT LIKE '%landlord_user_id = v_actor%';


-- G17: The SECURITY DEFINER current-owner predicate is not exposed in public.
SELECT CASE WHEN to_regprocedure('public.agent_assignment_is_current(uuid,uuid)') IS NULL
                 AND to_regprocedure('private.agent_assignment_is_current(uuid,uuid,uuid)') IS NOT NULL
                 AND to_regprocedure('private.agent_assignment_is_current(uuid,uuid)') IS NULL
            THEN 'PASS — current-owner predicate is private-schema only'
            ELSE 'FAIL — current-owner predicate is exposed in public' END AS result;


-- G18: Assignment visibility includes current co-owners, not just the original grantor.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — current co-owners can inspect Agent assignments'
            ELSE 'FAIL — assignment visibility is still tied to historical grantor' END AS result
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'property_agent_assignments'
  AND policyname = 'assignments_select_landlord_or_agent'
  AND qual LIKE '%owns_property%';

-- G19: All grant-history read/write policies authorize current owners.
SELECT CASE WHEN count(*) = 3 THEN 'PASS — grant history is manageable by current authorized owners'
            ELSE 'FAIL — grant history policies do not consistently use current ownership' END AS result
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'property_agent_assignment_permissions'
  AND policyname IN (
    'agent_assignment_permissions_select_participants',
    'agent_assignment_permissions_insert_owner',
    'agent_assignment_permissions_revoke_owner'
  )
  AND (COALESCE(qual, '') LIKE '%owns_property%'
       OR COALESCE(with_check, '') LIKE '%owns_property%');

-- G20: Atomic replacement revokes grants from former owners and supports re-grant.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — replacement RPC revalidates grantor ownership'
            ELSE 'FAIL — replacement RPC still binds authority to historical landlord' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'replace_agent_assignment_permissions'
  AND NOT p.prosecdef
  AND pg_get_functiondef(p.oid) LIKE '%po.landlord_user_id = ap.granted_by%'
  AND pg_get_functiondef(p.oid) NOT LIKE '%a.landlord_user_id = v_actor%';


-- C9: Retention policy configuration is writable only by service_role.
SELECT CASE
  WHEN c.relrowsecurity
   AND count(*) FILTER (WHERE p.cmd IN ('INSERT','UPDATE','DELETE')) = 2
   AND bool_and(p.roles::text = '{service_role}') FILTER (WHERE p.cmd IN ('INSERT','UPDATE'))
  THEN 'PASS — retention policy inputs are service-role managed'
  ELSE 'FAIL — retention policy configuration is not restricted to service_role'
END AS result
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
LEFT JOIN pg_policies p ON p.schemaname='public' AND p.tablename='retention_policies'
WHERE n.nspname='public' AND c.relname='retention_policies'
GROUP BY c.relrowsecurity;


-- G21: Effective delegated capability projection is SECURITY INVOKER and
-- returns only grants whose grantor remains a current property owner.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — effective grant projection is invoker-only and ownership-filtered'
            ELSE 'FAIL — effective grant projection is exposed or unsafe' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname='get_effective_agent_assignment_permissions'
  AND pg_get_function_identity_arguments(p.oid)='p_assignment_ids uuid[]'
  AND NOT p.prosecdef
  AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
  AND has_function_privilege('authenticated',p.oid,'EXECUTE')
  AND pg_get_functiondef(p.oid) LIKE '%private.agent_assignment_is_current%';

-- G22: The grantor ownership predicate is reusable by owner-facing projections,
-- while the Agent permission predicate itself still binds the assignment to
-- the authenticated Agent.
SELECT CASE WHEN count(*) = 1 THEN 'PASS — Agent identity remains enforced by the invoker permission predicate'
            ELSE 'FAIL — Agent identity binding was weakened' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname='has_agent_assignment_permission'
  AND NOT p.prosecdef
  AND pg_get_functiondef(p.oid) LIKE '%a.agent_user_id = public.self_profile_id()%'
  AND pg_get_functiondef(p.oid) LIKE '%private.agent_assignment_is_current(a.id, a.property_id, ap.granted_by)%';


-- G23: Assignment creation and permission replacement use the private
-- active-Agent predicate rather than the self-only public role/account probes.
SELECT CASE WHEN count(*) = 2 THEN 'PASS — both assignment RPCs use private active-Agent validation'
            ELSE 'FAIL — target Agent validation uses self-only public probes or is missing' END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('create_property_agent_assignment','replace_agent_assignment_permissions')
  AND pg_get_functiondef(p.oid) LIKE '%private.agent_profile_is_active_agent%'
  AND (
    (p.proname='create_property_agent_assignment'
      AND pg_get_functiondef(p.oid) NOT LIKE '%public.has_role(p_agent_user_id%')
    OR
    (p.proname='replace_agent_assignment_permissions'
      AND pg_get_functiondef(p.oid) NOT LIKE '%public.has_role(a.agent_user_id%')
  );


-- G24: Permission replacement serializes through an advisory lock and does not
-- require broad UPDATE rights on the assignment table.
SELECT CASE WHEN count(*) = 1
  AND NOT has_table_privilege('authenticated','public.property_agent_assignments','UPDATE')
  AND bool_and(pg_get_functiondef(p.oid) LIKE '%pg_advisory_xact_lock%'
               AND pg_get_functiondef(p.oid) NOT LIKE '%FOR UPDATE%')
  THEN 'PASS — permission replacement works without assignment UPDATE privilege'
  ELSE 'FAIL — permission replacement depends on broad assignment UPDATE privilege'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='replace_agent_assignment_permissions'
  AND pg_get_function_identity_arguments(p.oid)='p_assignment_id uuid, p_permission_codes text[]';

-- G25: Active-Agent target validation is a private, non-anon-callable helper.
SELECT CASE WHEN count(*) = 1
  AND bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE')
               AND has_function_privilege('authenticated',p.oid,'EXECUTE')
               AND p.prosecdef)
  THEN 'PASS — target Agent predicate is private and narrowly executable'
  ELSE 'FAIL — target Agent predicate is missing or overexposed'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='private' AND p.proname='agent_profile_is_active_agent'
  AND pg_get_function_identity_arguments(p.oid)='p_agent_profile_id uuid';


-- G26: New assignments are listing_agent only; management is capability-grant based.
SELECT CASE WHEN count(*) = 1
  AND bool_and(pg_get_functiondef(p.oid) LIKE '%p_scope IS DISTINCT FROM%'
               AND pg_get_functiondef(p.oid) LIKE '%Only listing_agent assignments are supported%')
  THEN 'PASS — assignment RPC rejects legacy Manager scopes'
  ELSE 'FAIL — assignment RPC still accepts Manager-style scopes'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='create_property_agent_assignment'
  AND pg_get_function_identity_arguments(p.oid)='p_property_id uuid, p_agent_user_id uuid, p_scope assignment_scope, p_starts_at date, p_expires_at date';

-- G27: Verification submission no longer relies on legacy assignment-scope hierarchy.
SELECT CASE WHEN to_regprocedure('public.has_assignment_with_scope(uuid,uuid,assignment_scope)') IS NULL
  AND count(*) = 1
  AND bool_and(pg_get_functiondef(p.oid) LIKE '%public.has_agent_assignment_permission%'
    AND pg_get_functiondef(p.oid) LIKE '%agent.properties.update_assigned%')
  THEN 'PASS — verification submission uses explicit property-update delegation, not Manager scope'
  ELSE 'FAIL — legacy assignment-scope authorization remains'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='submit_property_for_verification'
  AND pg_get_function_identity_arguments(p.oid)='p_property_id uuid';


-- G28: Active assignment access requires at least one effective grant from a
-- current owner; it is not merely an approved assignment row.
SELECT CASE WHEN count(*) = 1
  AND bool_and(NOT p.prosecdef
    AND pg_get_functiondef(p.oid) LIKE '%private.agent_assignment_has_current_grant%')
  THEN 'PASS — active Agent assignment reads require a current-owner grant'
  ELSE 'FAIL — stale approved assignments still authorize Agent reads'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='has_active_assignment'
  AND pg_get_function_identity_arguments(p.oid)='p_user uuid, p_property_id uuid';

-- G29: Agent assignment visibility is current-grant scoped; former landlords
-- do not retain access merely because they created the assignment.
SELECT CASE WHEN count(*) = 1
  AND bool_and(qual LIKE '%private.agent_assignment_has_current_grant%'
    AND qual LIKE '%owns_property%'
    AND qual NOT LIKE '%landlord_user_id = self_profile_id()%')
  THEN 'PASS — assignment RLS hides stale assignments from Agents and former owners'
  ELSE 'FAIL — assignment RLS retains historical participant access'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='property_agent_assignments'
  AND policyname='assignments_select_landlord_or_agent';

-- G30: Agent permission history is visible only for grants from current owners.
SELECT CASE WHEN count(*) = 1
  AND bool_and(qual LIKE '%private.agent_assignment_is_current%'
    AND qual LIKE '%owns_property%')
  THEN 'PASS — Agent grant-history reads are current-grant scoped'
  ELSE 'FAIL — Agent can read stale permission history'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='property_agent_assignment_permissions'
  AND policyname='agent_assignment_permissions_select_participants';

-- G31: Property verification submission requires explicit property-update delegation.
SELECT CASE WHEN count(*) = 1
  AND bool_and(pg_get_functiondef(p.oid) LIKE '%has_agent_assignment_permission%'
    AND pg_get_functiondef(p.oid) LIKE '%agent.properties.update_assigned%')
  THEN 'PASS — Agent verification submission requires delegated property-update authority'
  ELSE 'FAIL — verification submission bypasses delegated capability checks'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='submit_property_for_verification'
  AND pg_get_function_identity_arguments(p.oid)='p_property_id uuid';


-- G32: Agents may read only active, current-owner grants, never revoked history.
SELECT CASE WHEN count(*) = 1
  AND bool_and(qual LIKE '%property_agent_assignment_permissions.revoked_at IS NULL%'
    AND qual LIKE '%private.agent_assignment_is_current%')
  THEN 'PASS — revoked grant history is hidden from Agents'
  ELSE 'FAIL — Agent can inspect revoked or stale grant rows'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='property_agent_assignment_permissions'
  AND policyname='agent_assignment_permissions_select_participants';


-- G33: Pending assignment approval is available to any current authorized owner,
-- not only the historical assignment creator.
SELECT CASE WHEN count(*) = 1
  AND bool_and(p.prosecdef
    AND pg_get_functiondef(p.oid) LIKE '%owns_property(v_actor, property_id)%'
    AND pg_get_functiondef(p.oid) LIKE '%private.agent_profile_is_active_agent%'
    AND pg_get_functiondef(p.oid) NOT LIKE '%landlord_user_id = v_actor%')
  THEN 'PASS — current owners can approve pending Agent assignments'
  ELSE 'FAIL — assignment approval remains bound to the historical grantor'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='approve_property_agent_assignment'
  AND pg_get_function_identity_arguments(p.oid)='p_assignment_id uuid';


-- Phase 3A maintenance foundation assertions.
-- G34: Maintenance intake and timeline are forced through RLS.
SELECT CASE WHEN count(*) = 2
  AND bool_and(c.relrowsecurity AND c.relforcerowsecurity)
  THEN 'PASS — maintenance tables enforce RLS'
  ELSE 'FAIL — maintenance tables are missing or RLS is not forced'
END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN ('maintenance_requests','maintenance_work_updates');

-- G35: Authenticated users cannot mutate or delete maintenance rows directly.
SELECT CASE WHEN count(*) = 0
  THEN 'PASS — no direct maintenance UPDATE/DELETE grants'
  ELSE 'FAIL — direct maintenance mutation grants exist'
END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public'
  AND table_name IN ('maintenance_requests','maintenance_work_updates')
  AND grantee='authenticated'
  AND privilege_type IN ('UPDATE','DELETE','TRUNCATE');

-- G36: Anonymous users have no privileges on maintenance data.
SELECT CASE WHEN count(*) = 0
  THEN 'PASS — anon has no maintenance table grants'
  ELSE 'FAIL — anon has maintenance table grants'
END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public'
  AND table_name IN ('maintenance_requests','maintenance_work_updates')
  AND grantee='anon';

-- G37: Tenant request insertion is bound to the authenticated requester,
-- a real booking, and the same property.
SELECT CASE WHEN count(*) = 1
  AND bool_and(with_check LIKE '%b.student_id = maintenance_requests.requester_profile_id%'
    AND with_check LIKE '%b.property_id = maintenance_requests.property_id%'
    AND with_check LIKE '%b.id = maintenance_requests.booking_id%')
  THEN 'PASS — maintenance tenant intake is booking and property bound'
  ELSE 'FAIL — maintenance tenant intake is not bound to booking/property'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='maintenance_requests'
  AND policyname='maintenance_requests_insert_authorized';

-- G38: Agent maintenance access is checked through explicit delegated codes.
SELECT CASE WHEN count(*) = 4
  AND bool_and(
    CASE
      WHEN tablename='maintenance_requests' AND cmd='SELECT'
        THEN qual LIKE '%agent.maintenance.read_assigned%'
      WHEN tablename='maintenance_requests' AND cmd='INSERT'
        THEN with_check LIKE '%agent.maintenance.create_assigned%'
      WHEN tablename='maintenance_work_updates' AND cmd='SELECT'
        THEN qual LIKE '%agent.maintenance.read_assigned%'
      WHEN tablename='maintenance_work_updates' AND cmd='INSERT'
        THEN with_check LIKE '%agent.maintenance.update_assigned%'
      ELSE false
    END
  )
  THEN 'PASS — maintenance access uses exact delegated capabilities'
  ELSE 'FAIL — maintenance access is missing exact capability checks'
END AS result
FROM pg_policies
WHERE schemaname='public'
  AND (
    (tablename='maintenance_requests' AND policyname IN ('maintenance_requests_select_authorized','maintenance_requests_insert_authorized'))
    OR
    (tablename='maintenance_work_updates' AND policyname IN ('maintenance_work_updates_select_authorized','maintenance_work_updates_insert_staff'))
  );

-- G39: Unit references are constrained to the same property.
SELECT CASE WHEN count(*) = 1
  AND bool_and(pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (unit_id, property_id) REFERENCES units(id, property_id)%')
  THEN 'PASS — maintenance unit/property relationship is composite-FK enforced'
  ELSE 'FAIL — maintenance unit/property relationship is not enforced'
END AS result
FROM pg_constraint
WHERE conrelid='public.maintenance_requests'::regclass
  AND conname='maintenance_request_unit_property_fk';

-- G40: Tenant-visible and internal work updates are explicitly separated.
SELECT CASE WHEN count(*) = 1
  AND bool_and(qual LIKE '%tenant_visible%'
    AND qual LIKE '%owns_property%'
    AND qual LIKE '%agent.maintenance.read_assigned%')
  THEN 'PASS — maintenance timeline visibility is tenant/staff scoped'
  ELSE 'FAIL — maintenance timeline visibility is not safely separated'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='maintenance_work_updates'
  AND policyname='maintenance_work_updates_select_authorized';


-- Phase 3A.2 maintenance assignment and transition controls.
-- G41: maintenance assignment history is forced through RLS.
SELECT CASE WHEN count(*)=1 AND bool_and(relrowsecurity AND relforcerowsecurity)
  THEN 'PASS — maintenance assignment history forces RLS'
  ELSE 'FAIL — maintenance assignment history RLS is missing'
END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='maintenance_assignments';

-- G42: authenticated users can read but cannot directly mutate assignment history.
SELECT CASE WHEN
  bool_or(privilege_type='SELECT') AND
  count(*) FILTER (WHERE privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE'))=0
  THEN 'PASS — assignment history is read-only to authenticated users'
  ELSE 'FAIL — authenticated assignment history grants are unsafe'
END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public' AND table_name='maintenance_assignments'
  AND grantee='authenticated';

-- G43: only one active assignment may exist per maintenance request.
SELECT CASE WHEN count(*)=1 AND bool_and(indexdef LIKE '%WHERE (unassigned_at IS NULL)%')
  THEN 'PASS — one active maintenance assignment is enforced'
  ELSE 'FAIL — active assignment uniqueness is missing'
END AS result
FROM pg_indexes
WHERE schemaname='public' AND tablename='maintenance_assignments'
  AND indexname='maintenance_assignments_one_active_per_request_uidx';

-- G44: assignment and transition RPCs are SECURITY DEFINER with pinned search_path.
SELECT CASE WHEN count(*)=2
  AND bool_and(p.prosecdef AND EXISTS (
    SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'
  ))
  THEN 'PASS — maintenance RPCs are definer functions with pinned search_path'
  ELSE 'FAIL — maintenance RPC security configuration is incomplete'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('assign_maintenance_request','transition_maintenance_request');

-- G45: maintenance RPCs are not executable by anon or PUBLIC.
SELECT CASE WHEN count(*)=2
  AND bool_and(
    NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT EXISTS (
      SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) acl
      WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE'
    )
  )
  THEN 'PASS — maintenance RPC execution is restricted to authenticated'
  ELSE 'FAIL — maintenance RPC execute grants are too broad'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('assign_maintenance_request','transition_maintenance_request');

-- G46: assignment RPC uses a private target-Agent check because the public
-- delegated-permission helper intentionally evaluates only the current caller.
SELECT CASE WHEN pg_get_functiondef(p.oid) LIKE '%agent.maintenance.assign_assigned%'
  AND pg_get_functiondef(p.oid) LIKE '%private.agent_profile_is_active_agent%'
  AND pg_get_functiondef(p.oid) LIKE '%private.agent_assignment_is_current%'
  AND pg_get_functiondef(p.oid) LIKE '%agent.maintenance.read_assigned%'
  AND pg_get_functiondef(p.oid) LIKE '%agent.maintenance.update_assigned%'
  AND pg_get_functiondef(p.oid) NOT LIKE '%has_agent_assignment_permission(p_assigned_agent_profile_id%'
  THEN 'PASS — actor and target Agent capabilities are independently checked within the RPC'
  ELSE 'FAIL — maintenance assignment capability checks are incomplete'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='assign_maintenance_request';

-- G47: lifecycle RPC validates the transition graph and exact update capability.
SELECT CASE WHEN pg_get_functiondef(p.oid) ILIKE '%agent.maintenance.update_assigned%'
  AND pg_get_functiondef(p.oid) LIKE '%Invalid maintenance status transition%'
  AND pg_get_functiondef(p.oid) ILIKE '%for update%'
  THEN 'PASS — maintenance lifecycle RPC locks, authorizes and validates transitions'
  ELSE 'FAIL — maintenance lifecycle controls are missing'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='transition_maintenance_request';


-- Phase 3B: inspections, tenant complaints and team task controls.
-- G48: all Phase 3B tables force RLS and expose no direct authenticated mutation.
SELECT CASE WHEN count(*)=5 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity)
  THEN 'PASS — inspection, complaint and team-task tables force RLS'
  ELSE 'FAIL — Phase 3B workflow tables are missing or RLS is not forced'
END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN ('property_inspections','inspection_checklist_items','tenant_complaints','tenant_complaint_updates','property_team_tasks');

-- G49: authenticated users have no direct UPDATE/DELETE grants on Phase 3B tables.
SELECT CASE WHEN count(*)=0
  THEN 'PASS — Phase 3B workflow records cannot be directly updated or deleted'
  ELSE 'FAIL — direct Phase 3B mutation grants exist'
END AS result
FROM information_schema.role_table_grants
WHERE table_schema='public'
  AND table_name IN ('property_inspections','inspection_checklist_items','tenant_complaints','tenant_complaint_updates','property_team_tasks')
  AND grantee='authenticated'
  AND privilege_type IN ('UPDATE','DELETE','TRUNCATE');

-- G50: Agent inspections require the appropriate delegated capability.
SELECT CASE WHEN count(*)=2
  AND bool_and(
    CASE WHEN tablename='property_inspections' AND cmd='SELECT'
      THEN qual LIKE '%agent.inspections.read_assigned%'
    WHEN tablename='property_inspections' AND cmd='INSERT'
      THEN with_check LIKE '%agent.inspections.schedule_assigned%'
    ELSE false END
  )
  THEN 'PASS — inspection reads and scheduling require explicit Agent capabilities'
  ELSE 'FAIL — inspection authorization policies are incomplete'
END AS result
FROM pg_policies
WHERE schemaname='public' AND tablename='property_inspections'
  AND policyname IN ('property_inspections_select_authorized','property_inspections_insert_authorized');

-- G51: complaint requester visibility and staff management are separated.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='tenant_complaints'
    AND policyname='tenant_complaints_select_authorized' AND qual LIKE '%requester_profile_id%' AND qual LIKE '%agent.tenants.complaints.manage_assigned%')=1
  AND
  (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='tenant_complaint_updates'
    AND policyname='tenant_complaint_updates_select_authorized' AND qual LIKE '%tenant_visible%' AND qual LIKE '%agent.tenants.complaints.manage_assigned%')=1
  THEN 'PASS — complaint and timeline visibility is requester/staff scoped'
  ELSE 'FAIL — complaint visibility boundaries are incomplete'
END AS result;

-- G52: Phase 3B lifecycle RPCs are pinned SECURITY DEFINER functions and are not callable by anon.
SELECT CASE WHEN count(*)=3
  AND bool_and(p.prosecdef
    AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%')
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE'))
  THEN 'PASS — Phase 3B lifecycle RPCs are pinned and authenticated-only'
  ELSE 'FAIL — Phase 3B lifecycle RPC grants or search paths are unsafe'
END AS result
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('transition_property_inspection','transition_tenant_complaint','transition_property_team_task');


-- G53: maintenance attachments are private, property-scoped and immutable to authenticated clients.
SELECT CASE WHEN count(*)=1 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity)
  AND (SELECT count(*) FROM information_schema.role_table_grants
    WHERE table_schema='public' AND table_name='maintenance_attachments'
      AND grantee='authenticated' AND privilege_type IN ('UPDATE','DELETE','TRUNCATE'))=0
  AND (SELECT count(*) FROM pg_policies WHERE schemaname='public'
    AND tablename='maintenance_attachments'
    AND policyname IN ('maintenance_attachments_select_authorized','maintenance_attachments_insert_authorized'))=2
  THEN 'PASS — maintenance attachment metadata is forced-RLS, scoped and immutable'
  ELSE 'FAIL — maintenance attachment security controls are incomplete'
END AS result
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname='maintenance_attachments';


-- G54: attachment cap is database-enforced under concurrent inserts, not only checked in the API.
SELECT CASE WHEN count(*)=1
  AND bool_and(t.tgname='maintenance_attachment_limit_guard' AND NOT t.tgisinternal)
  AND EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='private' AND p.proname='enforce_maintenance_attachment_limit'
      AND p.prosecdef
      AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%')
      AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
  )
  THEN 'PASS — attachment cap uses a private pinned trigger guard'
  ELSE 'FAIL — attachment cap is not protected by a private trigger guard'
END AS result
FROM pg_trigger t
WHERE t.tgrelid='public.maintenance_attachments'::regclass
  AND t.tgname='maintenance_attachment_limit_guard';


-- G55: team task status changes append an immutable, RLS-scoped work timeline.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname='property_team_task_updates'
     AND c.relrowsecurity AND c.relforcerowsecurity)=1
  AND
  (SELECT count(*) FROM information_schema.role_table_grants
   WHERE table_schema='public' AND table_name='property_team_task_updates'
     AND grantee='authenticated' AND privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE'))=0
  AND
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='transition_property_team_task'
     AND pg_get_function_identity_arguments(p.oid)='p_task_id uuid, p_to_status text, p_message text'
     AND p.prosecdef AND pg_get_functiondef(p.oid) LIKE '%property_team_task_updates%'
     AND EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%')
     AND has_function_privilege('authenticated',p.oid,'EXECUTE')
     AND NOT has_function_privilege('anon',p.oid,'EXECUTE'))=1
  THEN 'PASS — team task timeline is append-only and written by the authorized lifecycle RPC'
  ELSE 'FAIL — team task timeline security or transition audit is incomplete'
END AS result;


-- G56: an inspection's assigned Agent must have current grants on that same property.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_policies
   WHERE schemaname='public' AND tablename='property_inspections'
     AND policyname='property_inspections_insert_authorized'
     AND with_check LIKE '%a.property_id = property_inspections.property_id%'
     AND with_check LIKE '%agent.inspections.read_assigned%'
     AND with_check LIKE '%agent.inspections.perform_assigned%'
     AND with_check NOT LIKE '%a.property_id = a.property_id%')=1
  THEN 'PASS — inspection assignee is bound to the inspection property'
  ELSE 'FAIL — inspection assignee property binding is missing or tautological'
END AS result;

-- G57: a team-task assignee must have a current read grant on the task property.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_policies
   WHERE schemaname='public' AND tablename='property_team_tasks'
     AND policyname='property_team_tasks_insert_authorized'
     AND with_check LIKE '%a.property_id = property_team_tasks.property_id%'
     AND with_check LIKE '%agent.team.read_assigned%'
     AND with_check NOT LIKE '%a.property_id = a.property_id%')=1
  THEN 'PASS — team-task assignee is bound to the task property'
  ELSE 'FAIL — team-task assignee property binding is missing or tautological'
END AS result;

-- G58: tenant complaints must match the requester's booking property and booked unit.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_policies
   WHERE schemaname='public' AND tablename='tenant_complaints'
     AND policyname='tenant_complaints_insert_requester'
     AND with_check LIKE '%b.property_id = tenant_complaints.property_id%'
     AND with_check LIKE '%b.student_id = tenant_complaints.requester_profile_id%'
     AND with_check LIKE '%bi.unit_id = tenant_complaints.unit_id%'
     AND with_check NOT LIKE '%b.property_id = b.property_id%')=1
  THEN 'PASS — complaint property and unit are bound to the requester booking'
  ELSE 'FAIL — complaint booking/property/unit binding is incomplete'
END AS result;

-- G59: maintenance requests must use a unit included in the requester's booking.
SELECT CASE WHEN
  (SELECT count(*) FROM pg_policies
   WHERE schemaname='public' AND tablename='maintenance_requests'
     AND policyname='maintenance_requests_insert_authorized'
     AND with_check LIKE '%b.property_id = maintenance_requests.property_id%'
     AND with_check LIKE '%bi.unit_id = maintenance_requests.unit_id%')=1
  THEN 'PASS — maintenance request unit is bound to the booking'
  ELSE 'FAIL — maintenance booking/unit binding is incomplete'
END AS result;


-- G60: reading team tasks must not authorize status transitions.
SELECT CASE WHEN
  EXISTS (SELECT 1 FROM public.permissions WHERE code='agent.team.update_assigned')
  AND pg_get_functiondef('public.transition_property_team_task(uuid,text,text)'::regprocedure)
      ILIKE '%agent.team.update_assigned%'
  AND pg_get_functiondef('public.transition_property_team_task(uuid,text,text)'::regprocedure)
      NOT ILIKE '%agent.team.read_assigned%'
  AND pg_get_functiondef('public.replace_agent_assignment_permissions(uuid,text[])'::regprocedure)
      ILIKE '%agent.team.update_assigned%'
  AND NOT has_function_privilege('anon','public.transition_property_team_task(uuid,text,text)','EXECUTE')
  THEN 'PASS — team task mutation requires a separately delegated update capability'
  ELSE 'FAIL — read-only team task permission can still authorize mutation'
END AS result;


-- G61: payment confirmation RPC binds provider reference/status to the exact attempt.
SELECT CASE WHEN
  pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure)
    ILIKE '%v_provider_ref IS DISTINCT FROM v_attempt.reference%'
  AND pg_get_functiondef('public.process_verified_payment(uuid,jsonb)'::regprocedure)
    ILIKE '%v_provider_status IS DISTINCT FROM ''success''%'
  AND NOT has_function_privilege('authenticated','public.process_verified_payment(uuid,jsonb)','EXECUTE')
  AND has_function_privilege('service_role','public.process_verified_payment(uuid,jsonb)','EXECUTE')
  THEN 'PASS — payment confirmation is provider-status/reference bound and service-role only'
  ELSE 'FAIL — payment confirmation provider binding or grants are unsafe'
END AS result;

-- G62: webhook claims are atomic, recoverable and inaccessible to user sessions.
SELECT CASE WHEN
  (SELECT count(*) FROM information_schema.columns
   WHERE table_schema='public' AND table_name='webhook_events'
     AND column_name IN ('processing_started_at','processing_attempts'))=2
  AND pg_get_functiondef('public.claim_paystack_webhook(text,text,jsonb)'::regprocedure)
    ILIKE '%interval ''5 minutes''%'
  AND NOT has_function_privilege('authenticated','public.claim_paystack_webhook(text,text,jsonb)','EXECUTE')
  AND has_function_privilege('service_role','public.claim_paystack_webhook(text,text,jsonb)','EXECUTE')
  THEN 'PASS — webhook claims have a recovery lease and service-role-only execution'
  ELSE 'FAIL — webhook claim recovery or grants are unsafe'
END AS result;


-- G63: account deletion requests expose own-row reads only; all writes go through guarded RPCs.
SELECT CASE WHEN
  EXISTS (SELECT 1 FROM pg_class WHERE oid='public.account_deletion_requests'::regclass
          AND relrowsecurity AND relforcerowsecurity)
  AND has_table_privilege('authenticated','public.account_deletion_requests','SELECT')
  AND NOT has_table_privilege('authenticated','public.account_deletion_requests','INSERT')
  AND NOT has_table_privilege('authenticated','public.account_deletion_requests','UPDATE')
  AND NOT has_table_privilege('authenticated','public.account_deletion_requests','DELETE')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public'
              AND tablename='account_deletion_requests'
              AND policyname='account_deletion_requests_select_own')
  THEN 'PASS — account deletion table is FORCE-RLS and session writes are RPC-only'
  ELSE 'FAIL — account deletion table grants or RLS are too broad'
END AS result;

-- G64: avatar uploads/deletes are owner-folder scoped; route must not use service_role.
SELECT CASE WHEN
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
          AND policyname='avatars_insert_owner' AND cmd='INSERT')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
          AND policyname='avatars_delete_owner' AND cmd='DELETE')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
          AND policyname='avatars_update_owner' AND cmd='UPDATE')
  THEN 'PASS — avatar storage has owner-folder mutation policies'
  ELSE 'FAIL — avatar storage owner policies are missing'
END AS result;


-- G65: authenticated avatar audit events are valid and remain user-event-only.
SELECT CASE WHEN
  EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
          WHERE t.typname='audit_event_type' AND e.enumlabel='user.avatar_update')
  AND pg_get_functiondef('public.log_audit_event(text,text,uuid,audit_severity,jsonb,uuid,text,uuid)'::regprocedure)
      ILIKE '%user.avatar_update%'
  THEN 'PASS — authenticated avatar audit event is explicitly allowlisted'
  ELSE 'FAIL — avatar audit event is unavailable to authenticated users'
END AS result;
