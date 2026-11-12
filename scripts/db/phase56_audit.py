"""Phase 5.6 §2 opening audit.

Reads the live TEST schema for the role/permission/RLS/helper/audit model
that this phase must build on. Read-only.
"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect


def rows(cur, sql, params=None):
    cur.execute(sql, params or ())
    cols = [d[0] for d in cur.description] if cur.description else []
    return cols, cur.fetchall()


def section(title):
    print(f"\n========== {title} ==========")


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print("TEST DB:", ident)

    with conn.cursor() as cur:
        section("ROLES")
        _, roles = rows(cur, """
            select id, name, display_name, description,
                   is_administrative, is_assignable_via_api
            from public.roles
            order by name;
        """)
        for r in roles:
            print(" ", r)

        section("PERMISSIONS")
        _, perms = rows(cur, """
            select id, code, description, category
            from public.permissions
            order by category, code;
        """)
        for p in perms:
            print(" ", p)
        print(f"  total permissions: {len(perms)}")

        section("ROLE_PERMISSION MAPPINGS")
        _, rps = rows(cur, """
            select r.name as role, p.code as perm
            from public.role_permissions rp
            join public.roles r on r.id = rp.role_id
            join public.permissions p on p.id = rp.permission_id
            order by r.name, p.code;
        """)
        # Build matrix
        from collections import defaultdict
        matrix = defaultdict(list)
        for role, perm in rps:
            matrix[role].append(perm)
        for role in sorted(matrix):
            print(f"  {role}: grants={len(matrix[role])}")
            for p in matrix[role]:
                print(f"     + {p}")

        section("USER_ROLES schema")
        _, cols = rows(cur, """
            select column_name, data_type, is_nullable, column_default
            from information_schema.columns
            where table_schema='public' and table_name='user_roles'
            order by ordinal_position;
        """)
        for c in cols:
            print(" ", c)

        section("USER_ROLES enum values (status)")
        _, ev = rows(cur, """
            select t.typname, e.enumlabel
            from pg_type t join pg_enum e on e.enumtypid=t.oid
            join pg_namespace n on n.oid=t.typnamespace
            where n.nspname='public' and t.typname in ('user_role_status','account_status','audit_severity','verification_status','verification_decision','verification_entity_type')
            order by t.typname, e.enumsortorder;
        """)
        for e in ev:
            print(" ", e)

        section("USER_ROLES existing rows (counts only)")
        _, counts = rows(cur, """
            select status, count(*) from public.user_roles
            group by status order by status;
        """)
        for c in counts:
            print(" ", c)

        section("ROLE_PERMISSION_ASSIGNMENT_HISTORY (if exists)")
        _, hist_tables = rows(cur, """
            select table_name from information_schema.tables
            where table_schema='public'
            and (table_name like '%role%' or table_name like '%history%')
            order by table_name;
        """)
        for t in hist_tables:
            print(" ", t[0])

        section("USER_STATUS / VERIFICATION")
        _, st = rows(cur, """
            select column_name, data_type from information_schema.columns
            where table_schema='public' and table_name='profiles'
            and column_name in ('account_status','verification_status','is_verified','email')
            order by column_name;
        """)
        for s in st:
            print(" ", s)

        section("SECURITY DEFINER functions in public")
        _, fns = rows(cur, """
            select p.proname, l.lanname, p.prosecdef, p.prokind,
                   pg_get_function_identity_arguments(p.oid)
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
            join pg_language l on l.oid = p.prolang
            where n.nspname='public'
            order by p.proname;
        """)
        for f in fns:
            print(" ", f)

        section("AUTHORIZATION HELPER EXECUTE grants")
        _, gr = rows(cur, """
            select routine_name, grantee, privilege_type
            from information_schema.role_routine_grants
            where routine_schema='public'
            order by routine_name, grantee;
        """)
        for g in gr:
            print(" ", g)

        section("RLS status (tables with RLS enabled)")
        _, rls = rows(cur, """
            select tablename, rowsecurity, forcerowsecurity
            from pg_tables where schemaname='public'
            order by tablename;
        """)
        for r in rls:
            print(" ", r)

        section("RLS policies on user_roles / roles / permissions")
        for tbl in ('roles','permissions','role_permissions','user_roles','user_permissions','profiles'):
            _, pols = rows(cur, """
                select polname, polcmd, polroles::text, pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
                from pg_policy where polrelid = %s::regclass;
            """, (f"public.{tbl}",))
            print(f"  -- {tbl} ({len(pols)} policies) --")
            for p in pols:
                print("   ", p)

        section("TABLE grants on roles / permissions / user_roles")
        _, tg = rows(cur, """
            select grantee, table_name, privilege_type
            from information_schema.role_table_grants
            where table_schema='public'
            and table_name in ('roles','permissions','role_permissions',
                               'user_roles','user_permissions','profiles')
            order by table_name, grantee, privilege_type;
        """)
        for t in tg:
            print(" ", t)

        section("AUDIT_LOGS columns + trust function")
        _, ac = rows(cur, """
            select column_name, data_type from information_schema.columns
            where table_schema='public' and table_name='audit_logs'
            order by ordinal_position;
        """)
        for c in ac:
            print(" ", c)
        _, af = rows(cur, """
            select p.proname, pg_get_function_identity_arguments(p.oid),
                   p.prosecdef
            from pg_proc p join pg_namespace n on n.oid=p.pronamespace
            where n.nspname='public' and p.proname like '%audit%';
        """)
        for f in af:
            print(" ", f)

        section("MIGRATIONS applied")
        _, m = rows(cur, """
            select version, name from supabase_migrations.schema_migrations
            order by version;
        """)
        for x in m:
            print(" ", x)

    conn.close()


if __name__ == "__main__":
    main()
