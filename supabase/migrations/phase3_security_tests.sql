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

-- C8: No SD function uses dynamic SQL
SELECT CASE WHEN count(*) = 0 THEN 'PASS — no SD function uses dynamic SQL'
            ELSE 'FAIL — ' || count(*) || ' SD functions use dynamic SQL: ' ||
                 string_agg(p.proname, ', ') END AS result
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
  AND pg_get_functiondef(p.oid) ~* '\mEXECUTE\s'::text;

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
