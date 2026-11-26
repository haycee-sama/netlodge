#!/usr/bin/env python3
"""Phase 2 — Post-application evidence capture.

Captures the new state of the identity foundation after migrations
0081-0085 were applied, for inclusion in the Phase 2 completion report.

Output: /home/z/my-project/download/phase2/post_apply_state.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase2/post_apply_state.json"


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
    out = {"ident": ident, "captured_at": "2026-11-19"}

    # 1. Identity tables count (12 existing + 2 new = 14)
    out["identity_table_count"] = q(cur, """
        select count(*) as n
        from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r'
          and c.relname in (
            'profiles','roles','permissions','role_permissions','user_roles',
            'user_permissions','landlord_profiles','student_profiles','agent_profiles',
            'property_ownerships','property_agent_assignments','user_status_history',
            'admin_action_approvals','admin_invitations'
          )
    """)[0]

    # 2. New table column listings
    for tname in ('admin_action_approvals', 'admin_invitations'):
        out.setdefault("new_tables", {})[tname] = q(cur, """
            select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as not_null
            from pg_attribute a
            join pg_class c on c.oid=a.attrelid
            join pg_namespace n on n.oid=c.relnamespace
            where n.nspname='public' and c.relname=%s and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """, (tname,))

    # 3. New policies on the new tables
    out["new_policies"] = q(cur, """
        select c.relname as table_name, p.polname as policy_name,
               case p.polcmd when '*' then 'ALL' when 'r' then 'SELECT'
                  when 'a' then 'INSERT' when 'w' then 'UPDATE' when 'd' then 'DELETE'
                  else p.polcmd::text end as command,
               pg_get_expr(p.polqual, p.polrelid) as using_expr
        from pg_policy p
        join pg_class c on c.oid=p.polrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public'
          and c.relname in ('admin_action_approvals','admin_invitations')
        order by c.relname, p.polname
    """)

    # 4. New function list (the 5 we added + revoke_user_permission)
    out["new_functions"] = q(cur, """
        select p.proname as name,
               pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer,
               case when p.proconfig is null then 'NONE'
                    else (select replace(s, 'search_path=', '')
                          from unnest(p.proconfig) as s
                          where s like 'search_path=%' limit 1) end as search_path
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public'
          and p.proname in ('issue_admin_invitation','accept_admin_invitation',
                            'revoke_admin_invitation','revoke_user_permission',
                            'admin_action_approvals_no_mutate_decided')
        order by p.proname, args
    """)

    # 5. New constraints on new tables + hardened tables
    out["new_constraints"] = q(cur, """
        select c.relname as table_name, k.conname, k.contype,
               pg_get_constraintdef(k.oid) as definition
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public'
          and (c.relname in ('admin_action_approvals','admin_invitations')
               or k.conname in ('user_permissions_revocation_consistency_check',
                                 'property_ownerships_one_primary_per_property_idx',
                                 'property_agent_assignments_one_active_per_agent_idx'))
          and k.contype in ('c','u','x','f','p')
        order by c.relname, k.contype, k.conname
    """)

    # 6. New indexes
    out["new_indexes"] = q(cur, """
        select c.relname as table_name, i.relname as index_name,
               ix.indisunique, ix.indpred is not null as is_partial,
               pg_get_indexdef(ix.indexrelid) as definition
        from pg_index ix
        join pg_class i on i.oid=ix.indexrelid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public'
          and (c.relname in ('admin_action_approvals','admin_invitations')
               or i.relname in (
                 'admin_action_approvals_requester_idx',
                 'admin_action_approvals_approver_idx',
                 'admin_action_approvals_resource_idx',
                 'admin_action_approvals_pending_idx',
                 'admin_action_approvals_correlation_idx',
                 'admin_invitations_invited_by_idx',
                 'admin_invitations_invitee_profile_idx',
                 'admin_invitations_status_idx',
                 'admin_invitations_expires_at_idx',
                 'admin_invitations_one_pending_per_email_role_idx',
                 'user_permissions_revoked_by_idx',
                 'user_permissions_user_active_idx',
                 'property_ownerships_one_primary_per_property_idx',
                 'property_agent_assignments_one_active_per_agent_idx'
               ))
        order by c.relname, i.relname
    """)

    # 7. Grants to the new tables and functions
    out["new_grants"] = q(cur, """
        select table_name, grantee, privilege_type
        from information_schema.role_table_grants
        where table_schema='public'
          and table_name in ('admin_action_approvals','admin_invitations')
        order by table_name, grantee, privilege_type
    """)

    out["new_function_grants"] = q(cur, """
        select p.proname as function_name,
               pg_get_function_identity_arguments(p.oid) as args,
               (select rolname from pg_roles where oid = acl.grantee) as grantee,
               acl.privilege_type
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace,
             lateral aclexplode(p.proacl) as acl
        where n.nspname='public'
          and p.proname in ('issue_admin_invitation','accept_admin_invitation',
                            'revoke_admin_invitation','revoke_user_permission')
        order by p.proname, grantee
    """)

    # 8. Migration ledger state for Phase 2
    out["phase2_ledger_entries"] = q(cur, """
        select version, name, tags
        from supabase_migrations.schema_migrations
        where version in (
          '0081_admin_action_approvals','0082_admin_invitations',
          '0083_user_permissions_hardening','0084_property_constraints',
          '0085_rls_and_grants'
        )
        order by version
    """)

    # 9. Existing identity tables unchanged — column count unchanged
    out["existing_table_column_counts"] = q(cur, """
        select c.relname as table_name, count(a.*) as column_count
        from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        join pg_attribute a on a.attrelid=c.oid
        where n.nspname='public' and c.relkind='r'
          and c.relname in (
            'profiles','roles','permissions','role_permissions','user_roles',
            'user_permissions','landlord_profiles','student_profiles','agent_profiles',
            'property_ownerships','property_agent_assignments','user_status_history'
          )
          and a.attnum > 0 and not a.attisdropped
        group by c.relname
        order by c.relname
    """)

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"Identity tables: {out['identity_table_count']['n']} (12 existing + 2 new = 14)")
    print(f"New policies: {len(out['new_policies'])}")
    print(f"New functions: {len(out['new_functions'])}")
    print(f"New constraints: {len(out['new_constraints'])}")
    print(f"New indexes: {len(out['new_indexes'])}")
    print(f"Grants on new tables: {len(out['new_grants'])}")
    print(f"Grants on new functions: {len(out['new_function_grants'])}")
    print(f"Ledger entries recorded: {len(out['phase2_ledger_entries'])}")
    conn.close()


if __name__ == "__main__":
    main()
