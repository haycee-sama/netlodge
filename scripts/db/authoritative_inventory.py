"""Authoritative inventory of the NetLodge TEST database.

Separates:
  - NetLodge application objects (public schema)
  - Supabase-managed objects (auth, storage, realtime, graphql, _realtime, etc.)
  - PostgreSQL system objects (pg_catalog, information_schema)
  - Extensions

Resolves the 76-vs-78 table discrepancy by distinguishing BASE TABLE vs VIEW.

Reads DATABASE_URL from env. Read-only. Refuses non-TEST DSN.
Writes a machine-readable + human-readable report to stdout and to
docs/rebuild/backups/test_inventory.json (authoritative, replaces prior).
The prior inventory is preserved as test_inventory.prev.json.
"""
import sys, os, json, datetime
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

INV_PATH = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "docs", "rebuild", "backups",
    "test_inventory.json"))
PREV_PATH = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "docs", "rebuild", "backups",
    "test_inventory.prev.json"))

# Schemas considered Supabase-managed (NOT application, NOT to be reset).
SUPABASE_SCHEMAS = {
    "auth", "storage", "realtime", "_realtime", "graphql", "graphql_public",
    "extensions", "vault", "pgbouncer", "pg_catalog", "information_schema",
    "pg_toast", "supabase_migrations", "pgbouncer_admin",
}


def fetch(cur, sql, args=None):
    if args is None:
        cur.execute(sql)
    else:
        cur.execute(sql, args)
    return cur.fetchall()


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    ts = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    inv = {
        "project_ref": ident["project_ref"],
        "database": ident["database"],
        "current_user": ident["user"],
        "server_addr": ident["server_addr"],
        "generated_at": ts,
        "postgres_version": fetch(cur, "select version();")[0][0],
    }

    # ---- All schemas ----
    schemas = [r[0] for r in fetch(cur, """
        select schema_name from information_schema.schemata
        where schema_name not like 'pg_temp%' and schema_name not like 'pg_toast%'
        order by 1;
    """)]
    inv["all_schemas"] = schemas
    inv["supabase_managed_schemas"] = sorted(s for s in schemas if s in SUPABASE_SCHEMAS)
    inv["application_schemas"] = sorted(s for s in schemas if s == "public")
    inv["other_schemas"] = sorted(s for s in schemas
                                  if s not in SUPABASE_SCHEMAS and s != "public")
    # netlodge_internal investigation
    inv["netlodge_internal_objects"] = fetch(cur, """
        select table_name, table_type from information_schema.tables
        where table_schema='netlodge_internal' order by 1;
    """) if "netlodge_internal" in schemas else []

    # ---- public-schema BASE TABLES vs VIEWS (resolves 76 vs 78) ----
    base_tables = [r[0] for r in fetch(cur, """
        select table_name from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE' order by 1;
    """)]
    views = [r[0] for r in fetch(cur, """
        select table_name from information_schema.tables
        where table_schema='public' and table_type='VIEW' order by 1;
    """)]
    matviews = [r[0] for r in fetch(cur, """
        select matviewname from pg_matviews where schemaname='public' order by 1;
    """)]
    inv["public_base_tables"] = base_tables
    inv["public_views"] = views
    inv["public_materialized_views"] = matviews

    # ---- Enums ----
    inv["public_enums"] = [
        {"name": r[0], "labels": r[1]} for r in fetch(cur, """
            select t.typname,
                   string_agg(e.enumlabel, ',' order by e.enumsortorder)
            from pg_type t join pg_enum e on e.enumtypid=t.oid
            join pg_namespace n on n.oid=t.typnamespace
            where n.nspname='public' group by t.typname order by 1;
        """)
    ]

    # ---- Other custom types (domains, composites, base) ----
    inv["public_other_types"] = [
        {"name": r[0], "kind": r[1]} for r in fetch(cur, """
            select t.typname, t.typtype
            from pg_type t join pg_namespace n on n.oid=t.typnamespace
            where n.nspname='public'
              and t.typtype not in ('e')  -- exclude enums (listed above)
              and t.typrelid = 0           -- exclude table rowtypes
              and not exists (select 1 from pg_class c where c.reltype=t.oid
                              and c.relkind in ('r','v','m'))
            order by 1;
        """)
    ]

    # ---- Functions vs procedures (PG 14+ supports procedures) ----
    inv["public_functions"] = [
        {"name": r[0], "kind": r[1], "args": r[2], "returns": r[3], "security": r[4]}
        for r in fetch(cur, """
            select p.proname,
                   case p.prokind when 'p' then 'procedure' when 'f' then 'function'
                                   when 'a' then 'aggregate' else p.prokind::text end,
                   pg_get_function_arguments(p.oid),
                   pg_get_function_result(p.oid),
                   p.prosecdef
            from pg_proc p join pg_namespace n on n.oid=p.pronamespace
            where n.nspname='public' order by p.proname;
        """)
    ]

    # ---- Triggers ----
    inv["public_triggers"] = [
        {"table": r[0], "name": r[1], "timing": r[2], "event": r[3]}
        for r in fetch(cur, """
            select event_object_table, trigger_name, action_timing, event_manipulation
            from information_schema.triggers
            where event_object_schema='public' order by 1,2,3,4;
        """)
    ]

    # ---- RLS enablement (including force-RLS) ----
    inv["public_rls_status"] = [
        {"table": r[0], "rls_enabled": r[1], "force_rls": r[2]}
        for r in fetch(cur, """
            select c.relname, c.relrowsecurity, c.relforcerowsecurity
            from pg_class c join pg_namespace n on n.oid=c.relnamespace
            where n.nspname='public' and c.relkind='r'
            order by 1;
        """)
    ]
    rls_enabled_tables = [t["table"] for t in inv["public_rls_status"] if t["rls_enabled"]]

    # ---- RLS policies ----
    inv["public_policies"] = [
        {"table": r[0], "policy": r[1], "command": r[2]}
        for r in fetch(cur, """
            select tablename, policyname, cmd
            from pg_policies where schemaname='public'
            order by tablename, policyname;
        """)
    ]

    # ---- Constraints by type ----
    inv["public_constraints"] = {
        "primary_keys": [r[0] for r in fetch(cur, """
            select conname from pg_constraint con
            join pg_namespace n on n.oid=connamespace
            join pg_class c on c.oid=con.conrelid
            where n.nspname='public' and con.contype='p' order by 1;""")],
        "foreign_keys": [r[0] for r in fetch(cur, """
            select conname from pg_constraint con
            join pg_namespace n on n.oid=connamespace
            where n.nspname='public' and con.contype='f' order by 1;""")],
        "unique": [r[0] for r in fetch(cur, """
            select conname from pg_constraint con
            join pg_namespace n on n.oid=connamespace
            where n.nspname='public' and con.contype='u' order by 1;""")],
        "check": [r[0] for r in fetch(cur, """
            select conname from pg_constraint con
            join pg_namespace n on n.oid=connamespace
            where n.nspname='public' and con.contype='c' order by 1;""")],
        "exclusion": [r[0] for r in fetch(cur, """
            select conname from pg_constraint con
            join pg_namespace n on n.oid=connamespace
            where n.nspname='public' and con.contype='x' order by 1;""")],
    }

    # ---- Indexes ----
    inv["public_indexes"] = [
        {"table": r[0], "index": r[1], "def": r[2]} for r in fetch(cur, """
            select tablename, indexname, indexdef
            from pg_indexes where schemaname='public'
            order by tablename, indexname;
        """)
    ]

    # ---- Grants on public tables ----
    inv["public_grants"] = [
        {"grantee": r[0], "table": r[1], "privilege": r[2]} for r in fetch(cur, """
            select grantee, table_name, privilege_type
            from information_schema.role_table_grants
            where table_schema='public' and grantor <> grantee
            order by table_name, grantee, privilege_type;
        """)
    ]

    # ---- Sequences ----
    inv["public_sequences"] = [r[0] for r in fetch(cur, """
        select sequence_name from information_schema.sequences
        where sequence_schema='public' order by 1;
    """)]

    # ---- Extensions ----
    inv["extensions"] = [
        {"name": r[0], "version": r[1]} for r in fetch(cur, """
            select extname, extversion from pg_extension order by 1;
        """)
    ]

    # ---- Storage buckets + policies ----
    inv["storage_buckets"] = [
        {"id": r[0], "name": r[1], "public": r[2]} for r in fetch(cur, """
            select id, name, public from storage.buckets order by name;
        """)
    ]
    inv["storage_policies"] = [
        {"name": r[0], "definition": r[1]} for r in fetch(cur, """
            select policyname, qual from pg_policies
            where schemaname='storage' order by policyname;
        """)
    ]

    # ---- Migration tracking ----
    try:
        cur.execute("select count(*) from supabase_migrations.schema_migrations;")
        inv["migration_tracking"] = {"table": "supabase_migrations.schema_migrations",
                                     "count": cur.fetchone()[0]}
    except Exception:
        inv["migration_tracking"] = {"table": None, "count": 0,
                                     "note": "no supabase_migrations.schema_migrations table"}

    # ---- Summary counts ----
    inv["counts"] = {
        "public_base_tables": len(base_tables),
        "public_views": len(views),
        "public_materialized_views": len(matviews),
        "public_enums": len(inv["public_enums"]),
        "public_other_types": len(inv["public_other_types"]),
        "public_functions_and_procedures": len(inv["public_functions"]),
        "public_triggers": len(inv["public_triggers"]),
        "public_rls_enabled_tables": len(rls_enabled_tables),
        "public_rls_policies": len(inv["public_policies"]),
        "public_indexes": len(inv["public_indexes"]),
        "public_grants": len(inv["public_grants"]),
        "public_sequences": len(inv["public_sequences"]),
        "public_pk_constraints": len(inv["public_constraints"]["primary_keys"]),
        "public_fk_constraints": len(inv["public_constraints"]["foreign_keys"]),
        "public_unique_constraints": len(inv["public_constraints"]["unique"]),
        "public_check_constraints": len(inv["public_constraints"]["check"]),
        "public_exclusion_constraints": len(inv["public_constraints"]["exclusion"]),
        "extensions": len(inv["extensions"]),
        "storage_buckets": len(inv["storage_buckets"]),
        "storage_policies": len(inv["storage_policies"]),
    }

    # Preserve previous inventory, then write authoritative
    if os.path.exists(INV_PATH):
        os.replace(INV_PATH, PREV_PATH)
    with open(INV_PATH, "w") as f:
        json.dump(inv, f, indent=2)
    print(json.dumps(inv["counts"], indent=2))
    print(f"\nWrote authoritative inventory: {INV_PATH}")
    if os.path.exists(PREV_PATH):
        print(f"Preserved previous inventory: {PREV_PATH}")
    conn.close()
    return inv


if __name__ == "__main__":
    main()
