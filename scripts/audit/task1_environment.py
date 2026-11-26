#!/usr/bin/env python3
"""Phase 1 Audit — Task 1: Database Environment Discovery.

Gathers environment-level evidence:
  - PostgreSQL version
  - Current database name and user
  - All schemas
  - All installed extensions
  - All database roles (memberships + key attributes)
  - Migration ledger state (supabase_migrations.schema_migrations)
  - Supabase project markers (auth schema, storage schema, realtime)
  - Connection architecture (pooler vs direct)

Output: /home/z/my-project/download/audit_evidence/task1_environment.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/audit_evidence/task1_environment.json"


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
    out = {"ident": ident, "sections": {}}

    # PostgreSQL version + current DB
    out["sections"]["server"] = q(cur, """
        select version() as version,
               current_database() as db,
               current_user as current_user,
               session_user as session_user,
               inet_server_addr() as server_addr,
               inet_server_port() as server_port,
               current_setting('server_version') as server_version,
               current_setting('server_version_num') as server_version_num
    """)[0]

    # Schemas
    out["sections"]["schemas"] = q(cur, """
        select n.nspname as schema,
               pg_catalog.pg_get_userbyid(n.nspowner) as owner,
               obj_description(n.oid, 'pg_namespace') as comment
        from pg_namespace n
        where n.nspname not like 'pg_toast%'
          and n.nspname not in ('pg_catalog','information_schema')
        order by n.nspname
    """)

    # Extensions
    out["sections"]["extensions"] = q(cur, """
        select e.extname as name,
               e.extversion as installed_version,
               n.nspname as schema,
               c.description
        from pg_extension e
        join pg_namespace n on n.oid = e.extnamespace
        left join pg_description c on c.objoid = e.oid and c.classoid = 'pg_extension'::regclass
        order by e.extname
    """)

    # Available (installable but not installed) extensions
    out["sections"]["available_extensions"] = q(cur, """
        select name, default_version, installed_version, comment
        from pg_available_extensions
        where installed_version is null
        order by name
    """)

    # All roles (pg_roles gives global view)
    out["sections"]["roles"] = q(cur, """
        select r.rolname as name,
               r.rolsuper as is_superuser,
               r.rolinherit as inherit,
               r.rolcreaterole as can_create_role,
               r.rolcreatedb as can_create_db,
               r.rolcanlogin as can_login,
               r.rolreplication as can_replicate,
               r.rolbypassrls as bypass_rls,
               r.rolconnlimit as conn_limit,
               r.rolvaliduntil as valid_until
        from pg_roles r
        where r.rolname not like 'pg_%'
        order by r.rolname
    """)

    # Role memberships (who is member of whom)
    out["sections"]["role_memberships"] = q(cur, """
        select r.rolname as role,
               m.rolname as member_of
        from pg_auth_members am
        join pg_roles r on r.oid = am.member
        join pg_roles m on m.oid = am.roleid
        order by r.rolname, m.rolname
    """)

    # Supabase-specific markers
    out["sections"]["supabase_markers"] = q(cur, """
        select n.nspname as schema, count(*) as table_count
        from pg_namespace n
        join pg_class c on c.relnamespace = n.oid
        where n.nspname in ('auth','storage','realtime','supabase_migrations','graphql','graphql_public','pgsodium','pgsodium_masks','net','vault','_realtime','supabase_functions')
          and c.relkind = 'r'
        group by n.nspname
        order by n.nspname
    """)

    # Migration ledger state
    try:
        out["sections"]["migration_ledger"] = q(cur, """
            select version, name, tags, length(statements) as stmt_len
            from supabase_migrations.schema_migrations
            order by version
        """)
    except Exception as e:
        out["sections"]["migration_ledger"] = {"error": str(e)}

    # Connection architecture
    cur.execute("select current_setting('pooler', true)")
    pooler_row = cur.fetchone()
    out["sections"]["connection"] = {
        "pooler_setting": pooler_row[0] if pooler_row else None,
        "dsn_addr": ident.get("server_addr"),
        "dsn_user": ident.get("user"),
    }

    # Default tablespaces
    out["sections"]["tablespaces"] = q(cur, """
        select spcname, pg_catalog.pg_get_userbyid(spcowner) as owner
        from pg_tablespace
        order by spcname
    """)

    # Database-level settings (RLS-related)
    out["sections"]["db_settings"] = q(cur, """
        select name, setting, unit, source, boot_val
        from pg_settings
        where name in ('row_security','default_transaction_isolation',
                       'log_min_messages','log_statement','track_activities',
                       'track_counts','statement_timeout','idle_in_transaction_session_timeout',
                       'audit.log','pgaudit.log','supabase_admin',
                       'app.secret_key','auth.jwt_secret')
           or name like 'supabase.%'
        order by name
    """)

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"Sections captured: {list(out['sections'].keys())}")
    print(f"  - schemas: {len(out['sections']['schemas'])}")
    print(f"  - extensions: {len(out['sections']['extensions'])}")
    print(f"  - roles: {len(out['sections']['roles'])}")
    print(f"  - migration_ledger rows: {len(out['sections'].get('migration_ledger', []))}")
    conn.close()


if __name__ == "__main__":
    main()
