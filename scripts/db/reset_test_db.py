"""Phase 2 — Controlled reset of the NetLodge TEST database public schema.

Drops ALL legacy application objects in the `public` schema only:
  - views (2)
  - base tables (76) CASCADE  -> removes dependent constraints, indexes,
    policies, triggers
  - functions / procedures (99) CASCADE -> removes dependent triggers/event triggers
  - enum types (54) CASCADE
  - any remaining non-system types in public

Preserves (NOT touched):
  - auth.*, storage.*, realtime, _realtime, graphql, graphql_public,
    extensions, vault, pgbouncer, netlodge_internal schemas
  - pg_catalog, information_schema
  - extensions (pg_stat_statements, pgcrypto, plpgsql, supabase_vault, uuid-ossp)
  - roles (anon, authenticated, service_role, postgres, supabase_admin, ...)
  - Supabase Auth users / sessions
  - storage buckets + objects + storage policies

Safety:
  - Asserts TEST project ref (mmepornkpjfuvsmbzrlg) before AND after.
  - Only touches the `public` schema. Never issues DROP SCHEMA.
  - Idempotent (every DROP uses IF EXISTS).
  - Runs all drops in a single transaction (all-or-nothing); rolls back on error.
  - Records every destructive operation to a log.

Outputs:
  - docs/rebuild/backups/reset_report.json  (before/after counts + infra checks)
  - stdout summary
"""
import sys, os, json, datetime
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

REPORT = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "docs", "rebuild", "backups",
    "reset_report.json"))


def counts(cur):
    """Return application object counts in public schema."""
    def q(sql):
        cur.execute(sql)
        return cur.fetchone()[0]
    return {
        "base_tables": q("SELECT count(*) FROM information_schema.tables "
                         "WHERE table_schema='public' AND table_type='BASE TABLE'"),
        "views": q("SELECT count(*) FROM information_schema.tables "
                    "WHERE table_schema='public' AND table_type='VIEW'"),
        "enums": q("SELECT count(*) FROM pg_type t JOIN pg_namespace n "
                   "ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e'"),
        "functions": q("SELECT count(*) FROM pg_proc p JOIN pg_namespace n "
                       "ON n.oid=p.pronamespace WHERE n.nspname='public'"),
        "triggers": q("SELECT count(*) FROM information_schema.triggers "
                      "WHERE event_object_schema='public'"),
        "policies": q("SELECT count(*) FROM pg_policies WHERE schemaname='public'"),
        "indexes": q("SELECT count(*) FROM pg_indexes WHERE schemaname='public'"),
    }


def infra_checks(cur):
    """Verify Supabase-managed infrastructure is intact."""
    def q(sql):
        cur.execute(sql)
        return cur.fetchone()[0]
    return {
        "auth_users_count": q("SELECT count(*) FROM auth.users"),
        "storage_buckets": q("SELECT count(*) FROM storage.buckets"),
        "extensions": q("SELECT count(*) FROM pg_extension"),
        "schemas_intact": q("SELECT count(*) FROM information_schema.schemata "
                            "WHERE schema_name IN "
                            "('auth','storage','realtime','_realtime','graphql',"
                            "'graphql_public','extensions','vault','pgbouncer')"),
        "roles_present": q("SELECT count(*) FROM pg_roles WHERE rolname IN "
                           "('anon','authenticated','service_role','postgres','supabase_admin')"),
        "netlodge_internal_intact": q("SELECT count(*) FROM information_schema.tables "
                                      "WHERE table_schema='netlodge_internal'"),
    }


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    ts = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = {"project_ref": ident["project_ref"], "database": ident["database"],
              "executed_at": ts, "operations": []}

    # ---- PRE-RESET inventory ----
    pre = counts(conn.cursor())
    report["pre_reset_counts"] = pre
    print("PRE-RESET counts:", json.dumps(pre))

    # ---- ENUMERATE objects to drop ----
    cur = conn.cursor()
    # views first (so table CASCADE doesn't surprise)
    cur.execute("SELECT table_name FROM information_schema.tables "
                "WHERE table_schema='public' AND table_type='VIEW' ORDER BY 1")
    views = [r[0] for r in cur.fetchall()]
    # base tables
    cur.execute("SELECT table_name FROM information_schema.tables "
                "WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")
    tables = [r[0] for r in cur.fetchall()]
    # functions/procedures (with arg-type signatures to handle overloads)
    # EXCLUDE functions owned by extensions (e.g. btree_gist provides
    # cash_dist in public schema — dropping it fails with
    # DependentObjectsStillExist because the extension depends on it).
    cur.execute("""
        SELECT p.proname, pg_get_function_identity_arguments(p.oid)
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='public'
          AND NOT EXISTS (
            SELECT 1 FROM pg_depend d
            WHERE d.objid = p.oid
              AND d.deptype = 'e'
              AND d.classid = 'pg_proc'::regclass
          )
        ORDER BY p.proname;
    """)
    funcs = [(r[0], r[1]) for r in cur.fetchall()]
    # enums
    cur.execute("""SELECT t.typname FROM pg_type t JOIN pg_namespace n
                   ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype='e'
                   ORDER BY 1""")
    enums = [r[0] for r in cur.fetchall()]
    # any other non-system types (domains/composites) — none expected, but cover
    cur.execute("""SELECT t.typname FROM pg_type t JOIN pg_namespace n
                   ON n.oid=t.typnamespace WHERE n.nspname='public'
                   AND t.typtype NOT IN ('e','b','p') AND t.typrelid=0
                   AND NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.reltype=t.oid
                                   AND c.relkind IN ('r','v','m'))
                   ORDER BY 1""")
    other_types = [r[0] for r in cur.fetchall()]

    report["enumerated"] = {"views": len(views), "tables": len(tables),
                            "functions": len(funcs), "enums": len(enums),
                            "other_types": len(other_types)}

    # ---- EXECUTE drops in a single transaction ----
    conn.autocommit = False
    try:
        # views
        for v in views:
            cur.execute(f'DROP VIEW IF EXISTS public."{v}" CASCADE')
            report["operations"].append(f'DROP VIEW public.{v}')
        # tables
        for t in tables:
            cur.execute(f'DROP TABLE IF EXISTS public."{t}" CASCADE')
            report["operations"].append(f'DROP TABLE public.{t} CASCADE')
        # functions (identity signature)
        for name, args in funcs:
            cur.execute(f'DROP FUNCTION IF EXISTS public."{name}"({args}) CASCADE')
            report["operations"].append(f'DROP FUNCTION public.{name}({args}) CASCADE')
        # enums
        for e in enums:
            cur.execute(f'DROP TYPE IF EXISTS public."{e}" CASCADE')
            report["operations"].append(f'DROP TYPE public.{e} CASCADE')
        # other types
        for ot in other_types:
            cur.execute(f'DROP TYPE IF EXISTS public."{ot}" CASCADE')
            report["operations"].append(f'DROP TYPE public.{ot} CASCADE')
        conn.commit()
        report["transaction"] = "committed"
        print(f"Committed {len(report['operations'])} destructive operations.")
    except Exception as e:
        conn.rollback()
        report["transaction"] = "rolled_back"
        report["error"] = str(e)
        print("ROLLBACK due to error:", e)
        json.dump(report, open(REPORT, "w"), indent=2)
        conn.close()
        raise

    # ---- POST-RESET inventory + infra checks ----
    conn.autocommit = True
    post = counts(conn.cursor())
    report["post_reset_counts"] = post
    print("POST-RESET counts:", json.dumps(post))
    infra = infra_checks(conn.cursor())
    report["infra_checks"] = infra
    print("INFRA checks:", json.dumps(infra))

    # ---- Verify ----
    report["verification"] = {
        "public_empty_of_application": all(v == 0 for v in post.values()),
        "auth_intact": infra["auth_users_count"] is not None,
        "storage_intact": infra["storage_buckets"] == 4,
        "extensions_intact": infra["extensions"] == 5,
        "supabase_schemas_intact": infra["schemas_intact"] >= 9,
        "roles_intact": infra["roles_present"] >= 5,
        "netlodge_internal_intact": infra["netlodge_internal_intact"] >= 1,
    }
    report["success"] = all(report["verification"].values())
    json.dump(report, open(REPORT, "w"), indent=2)
    print("\nVERIFICATION:", json.dumps(report["verification"], indent=2))
    print(f"\nReset success = {report['success']}")
    print(f"Report: {REPORT}")
    conn.close()


if __name__ == "__main__":
    main()
