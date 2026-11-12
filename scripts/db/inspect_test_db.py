"""Inventory the current TEST database: schemas, tables, enums, functions,
triggers, RLS, extensions, grants, storage buckets, migration history.

Reads DATABASE_URL from env. Non-destructive (read-only).
"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect


def q(cur, sql, label):
    cur.execute(sql)
    rows = cur.fetchall()
    print(f"\n=== {label} ({len(rows)}) ===")
    for r in rows:
        print("  ", r[0] if len(r) == 1 else r)
    return rows


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print("Connected to TEST database:")
    print("  database   =", ident["database"])
    print("  user       =", ident["user"])
    print("  project_ref=", ident["project_ref"])
    with conn.cursor() as cur:
        cur.execute("select version();")
        print("\nPostgreSQL version:", cur.fetchone()[0])

        q(cur, """
            select schema_name from information_schema.schemata
            where schema_name not in ('pg_catalog','information_schema','pg_toast')
            order by 1;
        """, "Schemas")

        q(cur, """
            select table_schema, table_name
            from information_schema.tables
            where table_schema in ('public')
            order by 1,2;
        """, "public-schema tables")

        q(cur, """
            select t.typname, string_agg(e.enumlabel, ',' order by e.enumsortorder)
            from pg_type t join pg_enum e on e.enumtypid = t.oid
            join pg_namespace n on n.oid = t.typnamespace
            where n.nspname = 'public'
            group by t.typname order by 1;
        """, "public-schema enums")

        q(cur, """
            select n.nspname, p.proname, pg_get_function_result(p.oid)
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public')
            order by 1,2;
        """, "public-schema functions")

        q(cur, """
            select event_object_schema, event_object_table, trigger_name,
                   action_timing, event_manipulation
            from information_schema.triggers
            where event_object_schema = 'public'
            order by 1,2,3;
        """, "public-schema triggers")

        q(cur, """
            select schemaname, tablename, rowsecurity, forcerowsecurity
            from pg_tables where schemaname = 'public' order by 1,2;
        """, "RLS status per public table")

        q(cur, """
            select extname, extversion from pg_extension order by 1;
        """, "Extensions")

        q(cur, """
            select grantee, table_schema, table_name, privilege_type
            from information_schema.role_table_grants
            where table_schema = 'public'
            order by 1,2,3,4;
        """, " Grants on public tables")

        # migration history
        try:
            q(cur, """
                select version, name, statements, installed_by, installed_at
                from supabase_migrations.schema_migrations order by version;
            """, "supabase_migrations history")
        except Exception as e:
            print("\n=== supabase_migrations history ===")
            print("  (not accessible:", e, ")")

        # storage buckets
        try:
            q(cur, """
                select id, name, public, created_at from storage.buckets order by 1;
            """, "storage.buckets")
        except Exception as e:
            print("\n=== storage.buckets ===")
            print("  (not accessible:", e, ")")

    conn.close()


if __name__ == "__main__":
    main()
