#!/usr/bin/env python3
"""Phase 3 — Post-apply evidence capture.

Captures the post-Phase-3 state of:
  - Phase 3 migration ledger entries
  - FORCE RLS on the 4 target tables
  - anon grants on sensitive tables (should be 0 now)
  - authenticated TRUNCATE/TRIGGER/REFERENCES counts (should be 0)
  - SD function EXECUTE grants to anon (should be 0 application functions)
  - storage.buckets settings (avatars + message-attachments should have limits)
  - get_user_balance body contains caller-identity check
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase3/post_apply_state.json"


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

    # 1. Phase 3 migration ledger entries
    out["phase3_ledger"] = q(cur, """
        select version, name from supabase_migrations.schema_migrations
        where version in ('0086_revoke_anon_function_execute','0087_revoke_destructive_privs',
                          '0088_force_rls_selective','0089_storage_bucket_hardening',
                          '0090_fix_get_user_balance')
        order by version
    """)

    # 2. FORCE RLS state on the 4 target tables
    out["force_rls_state"] = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced
        from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r'
          and c.relname in ('admin_action_approvals','user_status_history',
                            'bank_accounts','payment_methods')
        order by c.relname
    """)

    # 3. anon grants on sensitive tables (should be 0 on the 7 we hardened)
    out["anon_sensitive_table_grants"] = q(cur, """
        select table_name, privilege_type
        from information_schema.role_table_grants
        where table_schema='public' and grantee='anon'
          and table_name in ('bank_accounts','message_attachments','message_reports',
                             'payment_methods','refunds','review_images')
        order by table_name, privilege_type
    """)

    # 4. authenticated destructive privileges (should be 0)
    out["authenticated_destructive_privs"] = q(cur, """
        select privilege_type, count(*) as table_count
        from information_schema.role_table_grants
        where table_schema='public' and grantee='authenticated'
          and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')
        group by privilege_type
        order by privilege_type
    """)

    # 5. SD function EXECUTE grants to anon (should be 0 application SD functions)
    out["sd_functions_granted_to_anon"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace, lateral aclexplode(p.proacl) acl
        where n.nspname='public' and p.prosecdef
          and (acl.grantee = (select oid from pg_roles where rolname='anon')
               or acl.grantee = 0)
        order by p.proname
    """)

    # 6. storage.buckets settings
    out["storage_buckets"] = q(cur, """
        select id, name, public, file_size_limit, allowed_mime_types
        from storage.buckets
        order by id
    """)

    # 7. get_user_balance body contains caller-identity check
    out["get_user_balance_hardened"] = q(cur, """
        select case when count(*) > 0 then true else false end as is_hardened
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='get_user_balance'
          and pg_get_functiondef(p.oid) like '%Not authorized to view this user%'
    """)

    # 8. Summary counts
    out["summary"] = {
        "phase3_migrations_applied": len(out["phase3_ledger"]),
        "force_rls_tables": sum(1 for r in out["force_rls_state"] if r["rls_forced"]),
        "anon_sensitive_grants_remaining": len(out["anon_sensitive_table_grants"]),
        "authenticated_destructive_privs_remaining": sum(r["table_count"] for r in out["authenticated_destructive_privs"]),
        "sd_functions_granted_to_anon_remaining": len(out["sd_functions_granted_to_anon"]),
        "buckets_with_size_limit": sum(1 for r in out["storage_buckets"] if r["file_size_limit"]),
        "buckets_with_mime_filter": sum(1 for r in out["storage_buckets"] if r["allowed_mime_types"]),
        "get_user_balance_hardened": out["get_user_balance_hardened"][0]["is_hardened"] if out["get_user_balance_hardened"] else False,
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== PHASE 3 POST-APPLY SUMMARY ===")
    for k, v in out["summary"].items():
        print(f"  {k}: {v}")
    conn.close()


if __name__ == "__main__":
    main()
