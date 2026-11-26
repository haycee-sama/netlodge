#!/usr/bin/env python3
"""Phase 2 Entry Gate — verify Phase 1 HIGH-severity findings.

Re-checks the three HIGH findings (F-001, F-002, F-014) against the current
TEST database to determine whether they have been remediated since the
Phase 1 audit on 2026-11-18.

Output: /home/z/my-project/download/phase2/entry_gate.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase2/entry_gate.json"
os.makedirs(os.path.dirname(OUT), exist_ok=True)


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
    out = {"ident": ident, "inspection_date": "2026-11-19", "findings": {}}

    # F-001: RLS enabled but not FORCED
    out["findings"]["F-001_rls_forced"] = q(cur, """
        select
          count(*) filter (where relrowsecurity) as rls_enabled,
          count(*) filter (where relrowsecurity and relforcerowsecurity) as rls_forced,
          count(*) filter (where relrowsecurity and not relforcerowsecurity) as rls_not_forced
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = 'public'
    """)[0]

    # F-002: Missing FK indexes (re-use the corrected algorithm)
    out["findings"]["F-002_missing_fk_indexes"] = q(cur, """
        with fks as (
          select k.conrelid,
                 k.conname,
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
          select 1
          from idx_keys ik
          where ik.indrelid = fks.conrelid
            and ik.ikey[1:cardinality(fks.fk_cols)] = fks.fk_cols
            and ik.indisvalid
        )
        order by fks.table_name, fks.conname
    """)
    out["findings"]["F-002_total_fk_count"] = q(cur, """
        select count(*) as total_fks
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where k.contype = 'f' and n.nspname = 'public'
    """)[0]

    # F-014: Exclusion constraint on bookings (double-booking prevention)
    out["findings"]["F-014_exclusion_constraints"] = q(cur, """
        select c.relname as table_name,
               conname as constraint_name,
               pg_get_constraintdef(k.oid) as definition,
               contype
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and k.contype = 'x'
    """)
    out["findings"]["F-014_btree_gist_installed"] = q(cur, """
        select extname, extversion from pg_extension where extname = 'btree_gist'
    """)
    out["findings"]["F-014_bookings_indexes"] = q(cur, """
        select i.relname, am.amname, ix.indisunique, pg_get_indexdef(ix.indexrelid) as def
        from pg_index ix
        join pg_class i on i.oid = ix.indexrelid
        join pg_class c on c.oid = ix.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_am am on am.oid = i.relam
        where n.nspname = 'public' and c.relname = 'bookings'
        order by i.relname
    """)

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"\nF-001 (RLS not forced): {out['findings']['F-001_rls_forced']['rls_not_forced']} tables (Phase 1 baseline: 73)")
    print(f"F-002 (missing FK indexes): {len(out['findings']['F-002_missing_fk_indexes'])} (Phase 1 baseline: 53)")
    print(f"F-014 (exclusion constraints): {len(out['findings']['F-014_exclusion_constraints'])} (Phase 1 baseline: 0)")
    print(f"F-014 btree_gist installed: {len(out['findings']['F-014_btree_gist_installed'])} (Phase 1 baseline: 0)")
    conn.close()


if __name__ == "__main__":
    main()
