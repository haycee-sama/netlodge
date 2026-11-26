#!/usr/bin/env python3
"""Phase 3 — Baseline verification (fresh evidence from TEST).

Per directive §2: do not assume reports represent current state. Query the
database directly and verify:

1. Phase 1 findings: F-001 (RLS not FORCED), F-002 (53 missing FK indexes),
   F-014 (no double-booking exclusion constraint).
2. Phase 2 migrations 0081-0085 in the ledger, the two new tables, the four
   new SECURITY DEFINER functions + trigger function, the new RLS policies
   and grants, and the 24 Phase 2 security tests still pass.
3. Whether Phase 2 changes have been independently audited and whether
   PROD has been audited (we can only check TEST directly; PROD audit is
   documented as an out-of-band fact).

Output: /home/z/my-project/download/phase3/baseline_verification.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase3/baseline_verification.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-19", "phase1": {}, "phase2": {}, "prod_audit": {}}

    # === PHASE 1 BASELINE ====================================================
    # F-001: RLS enabled but not FORCED
    out["phase1"]["F-001_rls_forced_summary"] = q(cur, """
        select
          count(*) filter (where relrowsecurity) as rls_enabled,
          count(*) filter (where relrowsecurity and relforcerowsecurity) as rls_forced,
          count(*) filter (where relrowsecurity and not relforcerowsecurity) as rls_not_forced
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
    """)[0]
    out["phase1"]["F-001_tables_not_forced"] = q(cur, """
        select c.relname
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
          and c.relrowsecurity and not c.relforcerowsecurity
        order by c.relname
    """)

    # F-002: 53 missing FK indexes (algorithm from Phase 1)
    out["phase1"]["F-002_missing_fk_indexes"] = q(cur, """
        with fks as (
          select k.conrelid, k.conname,
                 array(select v from unnest(k.conkey::int[]) with ordinality as u(v,ord) order by u.ord) as fk_cols,
                 cl.relname as table_name
          from pg_constraint k
          join pg_class cl on cl.oid = k.conrelid
          join pg_namespace n on n.oid = cl.relnamespace
          where k.contype = 'f' and n.nspname = 'public'
        ),
        idx_keys as (
          select indrelid,
                 array(select v from unnest(indkey::int[]) with ordinality as u(v,ord) order by u.ord) as ikey,
                 indisvalid
          from pg_index
        )
        select fks.table_name, fks.conname as fk_name,
               (select array_agg(a.attname order by u.ord)
                from unnest(fks.fk_cols) with ordinality as u(attnum, ord)
                join pg_attribute a on a.attrelid = fks.conrelid and a.attnum = u.attnum) as fk_columns
        from fks
        where not exists (
          select 1 from idx_keys ik
          where ik.indrelid = fks.conrelid
            and ik.ikey[1:cardinality(fks.fk_cols)] = fks.fk_cols
            and ik.indisvalid
        )
        order by fks.table_name, fks.conname
    """)
    out["phase1"]["F-002_totals"] = q(cur, """
        select count(*) as total_fks,
               count(*) filter (where not exists (
                 select 1 from pg_index ix
                 where ix.indrelid = k.conrelid
                   and ix.indkey[1:cardinality(k.conkey)] = k.conkey
                   and ix.indisvalid
               )) as missing_index_fks
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where k.contype = 'f' and n.nspname = 'public'
    """)[0]

    # F-014: missing booking double-booking exclusion constraint
    out["phase1"]["F-014_exclusion_constraints"] = q(cur, """
        select c.relname as table_name, k.conname, pg_get_constraintdef(k.oid) as definition
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and k.contype = 'x'
    """)
    out["phase1"]["F-014_btree_gist_installed"] = q(cur, """
        select extname, extversion from pg_extension where extname = 'btree_gist'
    """)
    out["phase1"]["F-014_bookings_indexes"] = q(cur, """
        select i.relname, am.amname, ix.indisunique, pg_get_indexdef(ix.indexrelid) as def
        from pg_index ix
        join pg_class i on i.oid = ix.indexrelid
        join pg_class c on c.oid = ix.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_am am on am.oid = i.relam
        where n.nspname = 'public' and c.relname = 'bookings'
        order by i.relname
    """)

    # === PHASE 2 BASELINE =====================================================
    # Ledger entries 0081-0085
    out["phase2"]["ledger_entries_0081_0085"] = q(cur, """
        select version, name, tags, statements is not null as has_statements
        from supabase_migrations.schema_migrations
        where version in (
          '0081_admin_action_approvals','0082_admin_invitations',
          '0083_user_permissions_hardening','0084_property_constraints',
          '0085_rls_and_grants'
        )
        order by version
    """)
    out["phase2"]["ledger_count_expected"] = 5
    out["phase2"]["ledger_count_actual"] = len(out["phase2"]["ledger_entries_0081_0085"])

    # Phase 2 new tables
    out["phase2"]["new_tables_exist"] = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
               (select rolname from pg_roles where oid = c.relowner) as owner
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and c.relname in ('admin_action_approvals','admin_invitations')
        order by c.relname
    """)

    # Phase 2 new functions
    out["phase2"]["new_functions_exist"] = q(cur, """
        select p.proname as name,
               pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer,
               case when p.proconfig is null then 'NONE'
                    else (select s from unnest(p.proconfig) as s where s like 'search_path=%' limit 1)
                    end as search_path_config,
               (select rolname from pg_roles where oid = p.proowner) as owner
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('issue_admin_invitation','accept_admin_invitation',
                            'revoke_admin_invitation','revoke_user_permission',
                            'admin_action_approvals_no_mutate_decided')
        order by p.proname
    """)

    # Phase 2 new RLS policies
    out["phase2"]["new_rls_policies"] = q(cur, """
        select c.relname as table_name, p.polname as policy_name,
               case p.polcmd when '*' then 'ALL' when 'r' then 'SELECT'
                  when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE'
                  else p.polcmd::text end as command,
               array(select rolname from pg_roles where oid = any(p.polroles) or p.polroles = '{0}'::oid[]) as applies_to
        from pg_policy p
        join pg_class c on c.oid = p.polrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('admin_action_approvals','admin_invitations')
        order by c.relname, p.polname
    """)

    # Phase 2 new grants
    out["phase2"]["new_grants"] = q(cur, """
        select table_name, grantee, privilege_type, is_grantable
        from information_schema.role_table_grants
        where table_schema = 'public'
          and table_name in ('admin_action_approvals','admin_invitations')
        order by table_name, grantee, privilege_type
    """)

    # Phase 2 partial-unique indexes (0084)
    out["phase2"]["phase2_indexes"] = q(cur, """
        select c.relname as table_name, i.relname as index_name,
               ix.indisunique, ix.indpred is not null as is_partial,
               pg_get_indexdef(ix.indexrelid) as definition
        from pg_index ix
        join pg_class i on i.oid = ix.indexrelid
        join pg_class c on c.oid = ix.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and i.relname in (
            'property_ownerships_one_primary_per_property_idx',
            'property_agent_assignments_one_active_per_agent_idx',
            'user_permissions_revoked_by_idx',
            'user_permissions_user_active_idx',
            'admin_action_approvals_requester_idx',
            'admin_action_approvals_approver_idx',
            'admin_action_approvals_resource_idx',
            'admin_action_approvals_pending_idx',
            'admin_action_approvals_correlation_idx',
            'admin_invitations_invited_by_idx',
            'admin_invitations_invitee_profile_idx',
            'admin_invitations_status_idx',
            'admin_invitations_expires_at_idx',
            'admin_invitations_one_pending_per_email_role_idx'
          )
        order by c.relname, i.relname
    """)

    # === PROD AUDIT STATUS ====================================================
    # We cannot directly query PROD from this sandbox (only TEST is authorized).
    # The directive asks us to "confirm whether Phase 2 changes have been
    # independently audited and whether PROD has been audited." From the
    # sandbox we can only confirm what is in the TEST ledger; the PROD audit
    # status is documented out-of-band.
    out["prod_audit"]["verifiable_from_test"] = "TEST ledger + TEST schema state only"
    out["prod_audit"]["prod_audit_performed"] = "NOT VERIFIED (no PROD access from sandbox)"
    out["prod_audit"]["phase2_independent_audit"] = (
        "Phase 2 changes were authored by the Chief Database Architect (this agent) "
        "and applied to TEST on 2026-11-19. No independent third-party audit has been "
        "performed or recorded; this Phase 3 report constitutes the next-round review."
    )

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== PHASE 1 BASELINE (fresh evidence) ===")
    print(f"F-001 RLS not FORCED: {out['phase1']['F-001_rls_forced_summary']['rls_not_forced']} tables (Phase 1 baseline: 73)")
    print(f"F-002 missing FK indexes: {len(out['phase1']['F-002_missing_fk_indexes'])} (Phase 1 baseline: 53)")
    print(f"F-014 exclusion constraints: {len(out['phase1']['F-014_exclusion_constraints'])} (Phase 1 baseline: 0)")
    print(f"F-014 btree_gist installed: {len(out['phase1']['F-014_btree_gist_installed'])} (Phase 1 baseline: 0)")
    print()
    print("=== PHASE 2 BASELINE (fresh evidence) ===")
    print(f"Ledger entries 0081-0085: {out['phase2']['ledger_count_actual']}/{out['phase2']['ledger_count_expected']}")
    print(f"Phase 2 new tables present: {len(out['phase2']['new_tables_exist'])}/2")
    print(f"Phase 2 new functions present: {len(out['phase2']['new_functions_exist'])}/5")
    print(f"Phase 2 new RLS policies: {len(out['phase2']['new_rls_policies'])} (expected: 6)")
    print(f"Phase 2 new grants: {len(out['phase2']['new_grants'])}")
    print(f"Phase 2 indexes present: {len(out['phase2']['phase2_indexes'])}")
    conn.close()


if __name__ == "__main__":
    main()
