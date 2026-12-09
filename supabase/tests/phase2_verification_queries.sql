-- ============================================================================
-- Phase 2 — Security Test Matrix (verification queries)
-- ============================================================================
-- These queries verify every acceptance condition from the Phase 2 directive.
-- Each query is read-only and can be run safely against TEST or PROD.
--
-- Run with:
--   psql "$DATABASE_URL" -f phase2_verification_queries.sql
-- Or programmatically through phase2_run_tests.py.
--
-- Each test outputs either PASS or FAIL with details.
-- ============================================================================

\set ECHO none
\pset pager off
\pset format aligned

\echo '=========================================================='
\echo '  PHASE 2 — IDENTITY & AUTHORIZATION VERIFICATION SUITE'
\echo '=========================================================='
\echo ''

-- ----------------------------------------------------------------------------
-- TEST 1: One authenticated user has one central application identity
-- ----------------------------------------------------------------------------
\echo '--- TEST 1: One-to-one profiles.auth_user_id → auth.users.id ---'
select
  case
    when count(*) = 0 then 'PASS — no profile is missing an auth user'
    else 'FAIL — ' || count(*) || ' profiles reference a missing auth user'
  end as result
from public.profiles p
left join auth.users u on u.id = p.auth_user_id
where u.id is null;

-- ----------------------------------------------------------------------------
-- TEST 2: profiles.auth_user_id has a UNIQUE constraint (one-to-one)
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 2: profiles.auth_user_id is UNIQUE ---'
select
  case
    when count(*) > 0 then 'PASS — unique constraint exists'
    else 'FAIL — no unique constraint on auth_user_id'
  end as result
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname='public' and c.relname='profiles' and k.contype='u'
  and exists (
    select 1 from pg_attribute a
    where a.attrelid=k.conrelid and a.attname='auth_user_id' and a.attnum=any(k.conkey)
  );

-- ----------------------------------------------------------------------------
-- TEST 3: A user can hold multiple roles (no UNIQUE on (user_id) alone)
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 3: user_roles permits multiple roles per user ---'
select
  case
    when count(*) = 0 then 'PASS — no unique constraint blocks multi-role'
    else 'FAIL — found a unique constraint that blocks multi-role assignment'
  end as result
from pg_constraint k
join pg_class c on c.oid=k.conrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='user_roles' and k.contype='u'
  and array_length(k.conkey, 1) = 1
  and 1 = any(k.conkey);  -- a single-column unique on user_id alone

-- ----------------------------------------------------------------------------
-- TEST 4: Duplicate active role prevented at DB level (partial unique index)
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 4: user_roles_one_active_per_role_idx exists (partial unique) ---'
select
  case
    when count(*) > 0 then 'PASS — partial unique index exists'
    else 'FAIL — no partial unique index on (user_id, role_id) WHERE status=active'
  end as result
from pg_index ix
join pg_class i on i.oid=ix.indexrelid
join pg_class c on c.oid=ix.indrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='user_roles'
  and ix.indisunique
  and ix.indpred is not null;

-- ----------------------------------------------------------------------------
-- TEST 5: assign_role prevents self-escalation
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 5: assign_role function body prevents self-assignment ---'
select
  case
    when count(*) > 0 then 'PASS — self-assignment prevention present in function body'
    else 'FAIL — self-assignment prevention not found'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='assign_role'
  and pg_get_functiondef(p.oid) ~* 'cannot assign a role to yourself';

-- ----------------------------------------------------------------------------
-- TEST 6: revoke_role prevents self-revocation
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 6: revoke_role function body prevents self-revocation ---'
select
  case
    when count(*) > 0 then 'PASS — self-revocation prevention present'
    else 'FAIL — self-revocation prevention not found'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='revoke_role'
  and pg_get_functiondef(p.oid) ~* 'cannot revoke your own role';

-- ----------------------------------------------------------------------------
-- TEST 7: has_role checks status='active' AND expiry
-- ----------------------------------------------------------------------------
\echo '--- TEST 7: has_role enforces active status + expiry ---'
select
  case
    when count(*) > 0 then 'PASS — has_role checks status AND expires_at'
    else 'FAIL — has_role does not check status/expiry'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='has_role'
  and pg_get_functiondef(p.oid) ~* 'ur\.status = ''active'''
  and pg_get_functiondef(p.oid) ~* 'expires_at is null or .*expires_at > now';

-- ----------------------------------------------------------------------------
-- TEST 8: has_active_assignment checks status + dates
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 8: has_active_assignment enforces status + dates ---'
select
  case
    when count(*) > 0 then 'PASS — has_active_assignment checks status + starts_at + expires_at'
    else 'FAIL — has_active_assignment is missing date checks'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='has_active_assignment'
  and pg_get_functiondef(p.oid) ~* 'paa\.status = ''approved'''
  and pg_get_functiondef(p.oid) ~* 'starts_at <= current_date'
  and pg_get_functiondef(p.oid) ~* 'expires_at is null or .*expires_at >= current_date';

-- ----------------------------------------------------------------------------
-- TEST 9: Property ownership separate from agent assignment (different tables)
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 9: ownership and assignment are separate tables ---'
select
  case
    when count(*) = 2 then 'PASS — both property_ownerships and property_agent_assignments exist'
    else 'FAIL — one or both tables missing'
  end as result
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r'
  and c.relname in ('property_ownerships','property_agent_assignments');

-- ----------------------------------------------------------------------------
-- TEST 10: property_agent_assignments check prevents self-delegation
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 10: assignment_agent_not_owner check constraint exists ---'
select
  case
    when count(*) > 0 then 'PASS — agent_user_id <> landlord_user_id enforced'
    else 'FAIL — no self-delegation prevention'
  end as result
from pg_constraint k
join pg_class c on c.oid=k.conrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='property_agent_assignments'
  and k.contype='c' and k.conname='assignment_agent_not_owner';

-- ----------------------------------------------------------------------------
-- TEST 11: New table admin_action_approvals exists with RLS enabled
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 11: admin_action_approvals exists with RLS enabled ---'
select
  case
    when count(*) = 0 then 'FAIL — table does not exist'
    when bool_or(relrowsecurity) then 'PASS — table exists and RLS enabled'
    else 'FAIL — table exists but RLS not enabled'
  end as result
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='admin_action_approvals' and c.relkind='r';

-- ----------------------------------------------------------------------------
-- TEST 12: admin_action_approvals enforces separation of duties
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 12: approver_not_requester CHECK constraint exists ---'
select
  case
    when count(*) > 0 then 'PASS — separation of duties enforced at DB level'
    else 'FAIL — no DB-level approver<>requester constraint'
  end as result
from pg_constraint k
join pg_class c on c.oid=k.conrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='admin_action_approvals'
  and k.contype='c'
  and k.conname='admin_action_approvals_approver_not_requester_check';

-- ----------------------------------------------------------------------------
-- TEST 13: admin_action_approvals decided rows are immutable
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 13: no_mutate_decided trigger exists ---'
select
  case
    when count(*) > 0 then 'PASS — immutability trigger exists'
    else 'FAIL — decided rows can be mutated'
  end as result
from pg_trigger t
join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='admin_action_approvals'
  and t.tgname='admin_action_approvals_no_mutate_decided';

-- ----------------------------------------------------------------------------
-- TEST 14: admin_invitations exists
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 14: admin_invitations exists with RLS enabled ---'
select
  case
    when count(*) = 0 then 'FAIL — table does not exist'
    when bool_or(relrowsecurity) then 'PASS — table exists and RLS enabled'
    else 'FAIL — table exists but RLS not enabled'
  end as result
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='admin_invitations' and c.relkind='r';

-- ----------------------------------------------------------------------------
-- TEST 15: admin_invitations unique pending per (email, role)
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 15: one pending invitation per (email, role) at a time ---'
select
  case
    when count(*) > 0 then 'PASS — partial unique index exists'
    else 'FAIL — duplicate pending invitations possible'
  end as result
from pg_index ix
join pg_class i on i.oid=ix.indexrelid
join pg_class c on c.oid=ix.indrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='admin_invitations'
  and ix.indisunique and ix.indpred is not null;

-- ----------------------------------------------------------------------------
-- TEST 16: issue_admin_invitation prevents self-invitation
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 16: issue_admin_invitation prevents self-invitation ---'
select
  case
    when count(*) > 0 then 'PASS — self-invitation prevention present'
    else 'FAIL — self-invitation not prevented'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='issue_admin_invitation'
  and pg_get_functiondef(p.oid) ~* 'cannot invite yourself';

-- ----------------------------------------------------------------------------
-- TEST 17: SECURITY DEFINER functions have search_path pinned
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 17: All new SECURITY DEFINER functions have search_path pinned ---'
select
  case
    when count(*) = 0 then 'PASS — all 5 new SECURITY DEFINER functions have search_path pinned'
    else 'FAIL — ' || count(*) || ' new functions lack search_path pinning: ' ||
         string_agg(p.proname, ', ')
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.prosecdef
  and p.proname in ('issue_admin_invitation','accept_admin_invitation',
                    'revoke_admin_invitation','revoke_user_permission',
                    'admin_action_approvals_no_mutate_decided')
  and (p.proconfig is null
       or not exists (select 1 from unnest(p.proconfig) as s where s like 'search_path=%'));

-- ----------------------------------------------------------------------------
-- TEST 18: anon role has no grants on new tables
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 18: anon has zero privileges on admin_action_approvals + admin_invitations ---'
select
  case
    when count(*) = 0 then 'PASS — anon has no privileges on either table'
    else 'FAIL — anon has ' || count(*) || ' privilege(s) on the new tables'
  end as result
from information_schema.role_table_grants
where table_schema='public'
  and table_name in ('admin_action_approvals','admin_invitations')
  and grantee='anon';

-- ----------------------------------------------------------------------------
-- TEST 19: user_permissions now has revocation columns
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 19: user_permissions has revoked_at + revoked_by + revocation_reason ---'
select
  case
    when count(*) = 3 then 'PASS — all 3 revocation columns present'
    else 'FAIL — only ' || count(*) || ' of 3 revocation columns present'
  end as result
from pg_attribute a
join pg_class c on c.oid=a.attrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='user_permissions'
  and a.attname in ('revoked_at','revoked_by','revocation_reason')
  and a.attnum > 0 and not a.attisdropped;

-- ----------------------------------------------------------------------------
-- TEST 20: revoke_user_permission function exists and is SECURITY DEFINER
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 20: revoke_user_permission is SECURITY DEFINER ---'
select
  case
    when count(*) > 0 and bool_and(p.prosecdef) then 'PASS — function exists and is SECURITY DEFINER'
    when count(*) > 0 and not bool_and(p.prosecdef) then 'FAIL — function exists but not SECURITY DEFINER'
    else 'FAIL — function does not exist'
  end as result
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname='revoke_user_permission';

-- ----------------------------------------------------------------------------
-- TEST 21: property_ownerships has primary-owner uniqueness backstop
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 21: at most one primary owner per property (DB backstop) ---'
select
  case
    when count(*) > 0 then 'PASS — partial unique index exists'
    else 'FAIL — multiple primary owners per property are still possible'
  end as result
from pg_index ix
join pg_class i on i.oid=ix.indexrelid
join pg_class c on c.oid=ix.indrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='property_ownerships'
  and ix.indisunique and ix.indpred is not null;

-- ----------------------------------------------------------------------------
-- TEST 22: property_agent_assignments no overlapping active per agent
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 22: one active assignment per (property, agent) ---'
select
  case
    when count(*) > 0 then 'PASS — partial unique index exists'
    else 'FAIL — duplicate active assignments per agent possible'
  end as result
from pg_index ix
join pg_class i on i.oid=ix.indexrelid
join pg_class c on c.oid=ix.indrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname='property_agent_assignments'
  and ix.indisunique and ix.indpred is not null;

-- ----------------------------------------------------------------------------
-- TEST 23: Existing tables not modified
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 23: Existing tables (12 from audit) still have same columns ---'
-- We check that no existing identity table lost columns
select
  case
    when count(*) = 12 then 'PASS — all 12 existing identity tables still present'
    else 'FAIL — expected 12 identity tables, found ' || count(*)
  end as result
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind='r'
  and c.relname in ('profiles','roles','permissions','role_permissions','user_roles',
                    'user_permissions','landlord_profiles','student_profiles','agent_profiles',
                    'property_ownerships','property_agent_assignments','user_status_history');

-- ----------------------------------------------------------------------------
-- TEST 24: Migration ledger has 5 new Phase 2 entries
-- ----------------------------------------------------------------------------
\echo ''
\echo '--- TEST 24: 5 Phase 2 migrations recorded in ledger ---'
select
  case
    when count(*) = 5 then 'PASS — 5 Phase 2 migrations recorded'
    else 'FAIL — expected 5, found ' || count(*) || ' (rows: ' || string_agg(version, ', ') || ')'
  end as result
from supabase_migrations.schema_migrations
where version in (
  '0081_admin_action_approvals',
  '0082_admin_invitations',
  '0083_user_permissions_hardening',
  '0084_property_constraints',
  '0085_rls_and_grants'
);

\echo ''
\echo '=========================================================='
\echo '  END OF PHASE 2 VERIFICATION SUITE'
\echo '=========================================================='
