#!/usr/bin/env python3
"""Phase 4.1 Stage 1 — Verify TEST ledger + re-audit F-002 FK index count.

Per directive §24: "carry forward the existing Phase 1 finding F-002
concerning missing foreign-key indexes. The Phase 4 report gives a count
of 56, while the original Phase 1 report recorded 53. Re-audit the live
schema and establish the correct current count instead of assuming
either figure."

Method: for every FOREIGN KEY constraint on a public.* table, check
whether an index exists that "covers" the FK column(s) as its leading
column(s). An FK without a covering index is the F-002 defect.
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/stage1_ledger_and_f002.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-20"}

    # 1. Ledger: all migrations 0080-0095
    out["ledger_0080_0095"] = q(cur, """
        select version, name from supabase_migrations.schema_migrations
        where version like '008%' or version like '009%'
        order by version
    """)

    # 2. Verify Phase 4 migrations are recorded in ledger
    expected_p4 = [
        "0091_install_btree_gist_resolve_overlap",
        "0092_booking_items_gist_exclusion",
        "0093_property_ownership_transfer",
        "0094_update_create_booking_add_batch_expiry",
        "0095_units_inventory_hardening",
    ]
    ledger_versions = {r["version"] for r in out["ledger_0080_0095"]}
    out["phase4_in_ledger"] = {v: (v in ledger_versions) for v in expected_p4}

    # 3. F-002 re-audit: FK constraints vs covering indexes
    # For each FK, check if there is an index whose leading column(s) match
    # the FK column(s). This is the standard "missing FK index" check.
    out["f002_fk_audit"] = q(cur, """
        with fks as (
            select n.nspname as schema_name,
                   cl.relname as table_name,
                   k.conname as constraint_name,
                   array_agg(att.attname order by u.ord) as fk_columns
            from pg_constraint k
            join pg_class cl on cl.oid = k.conrelid
            join pg_namespace n on n.oid = cl.relnamespace
            join lateral unnest(k.conkey) with ordinality as u(attnum, ord) on true
            join pg_attribute att on att.attrelid = cl.oid and att.attnum = u.attnum
            where n.nspname = 'public' and k.contype = 'f'
            group by n.nspname, cl.relname, k.conname
        ),
        indexes as (
            select n.nspname as schema_name,
                   cl.relname as table_name,
                   i.relname as index_name,
                   array_agg(att.attname order by u.ord) as index_columns
            from pg_index ix
            join pg_class i on i.oid = ix.indexrelid
            join pg_class cl on cl.oid = ix.indrelid
            join pg_namespace n on n.oid = cl.relnamespace
            join lateral unnest(ix.indkey) with ordinality as u(attnum, ord) on true
            join pg_attribute att on att.attrelid = cl.oid and att.attnum = u.attnum
            where n.nspname = 'public'
            group by n.nspname, cl.relname, i.relname
        )
        select f.table_name,
               f.constraint_name,
               f.fk_columns,
               coalesce(
                 (select array_agg(i.index_name order by i.index_name)
                  from indexes i
                  where i.table_name = f.table_name
                    and i.index_columns[1:array_length(f.fk_columns,1)]
                        = f.fk_columns[1:array_length(f.fk_columns,1)]),
                 '{}'::text[]
               ) as covering_indexes
        from fks f
        order by f.table_name, f.constraint_name
    """)

    # 4. F-002 summary: count FKs with NO covering index
    total_fks = len(out["f002_fk_audit"])
    missing = [r for r in out["f002_fk_audit"] if not r["covering_indexes"]]
    out["f002_summary"] = {
        "total_fk_constraints": total_fks,
        "fks_with_covering_index": total_fks - len(missing),
        "fks_missing_covering_index": len(missing),
        "phase1_reported_count": 53,
        "phase4_reported_count": 56,
        "live_audit_count": len(missing),
    }

    # 5. Show the missing-index FKs (the actual F-002 defect list)
    out["f002_missing_list"] = [
        {"table": m["table_name"], "constraint": m["constraint_name"], "fk_columns": m["fk_columns"]}
        for m in missing
    ]

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== STAGE 1 SUMMARY ===")
    print(f"Phase 4 migrations in ledger: {sum(out['phase4_in_ledger'].values())}/5")
    for v, present in out["phase4_in_ledger"].items():
        print(f"  {'✓' if present else '✗'} {v}")
    print()
    print("=== F-002 FK INDEX RE-AUDIT ===")
    print(f"Total FK constraints in public schema: {out['f002_summary']['total_fk_constraints']}")
    print(f"FKs WITH covering index:               {out['f002_summary']['fks_with_covering_index']}")
    print(f"FKs MISSING covering index:            {out['f002_summary']['fks_missing_covering_index']}")
    print(f"  Phase 1 reported: 53")
    print(f"  Phase 4 reported: 56")
    print(f"  Live audit count: {out['f002_summary']['fks_missing_covering_index']}")
    print()
    print("=== Sample of missing-index FKs (first 15) ===")
    for m in out["f002_missing_list"][:15]:
        print(f"  {m['table']:<30} {m['constraint']:<45} cols={m['fk_columns']}")
    conn.close()


if __name__ == "__main__":
    main()
