#!/usr/bin/env python3
"""Phase 1 Audit — Task 2: Complete Table & Column Inventory.

For every public-schema table (plus selected auth/storage tables where
relevant), capture:
  - Schema, name, owner, row count (estimate)
  - RLS enabled / forced
  - Columns: name, type, nullable, default, identity
  - Primary keys, unique constraints, check constraints
  - Foreign keys (referenced table+columns)
  - Indexes (name, columns, unique, partial, expression)
  - Triggers attached
  - Approximate row count (safe — uses pg_class.reltuples)

Output: /home/z/my-project/download/audit_evidence/task2_tables.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/audit_evidence/task2_tables.json"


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
    out = {"ident": ident, "tables": []}

    # 1. All tables in public schema (NetLodge-owned tables)
    tables = q(cur, """
        select n.nspname as schema,
               c.relname as name,
               pg_catalog.pg_get_userbyid(c.relowner) as owner,
               c.relpersistence as persistence,
               c.reltuples::bigint as row_estimate,
               c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced,
               obj_description(c.oid, 'pg_class') as comment
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r'
          and n.nspname = 'public'
        order by c.relname
    """)

    for t in tables:
        info = dict(t)
        full = f"{t['schema']}.{t['name']}"

        # Columns
        info["columns"] = q(cur, """
            select a.attname as name,
                   pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
                   a.attnotnull as not_null,
                   pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) as default,
                   a.attidentity as identity,
                   a.attnum as ordinal,
                   col_description(a.attrelid, a.attnum) as comment
            from pg_attribute a
            left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
            where a.attrelid = %s::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum
        """, (full,))

        # Primary keys
        info["primary_key"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as columns
            from pg_constraint k
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            where k.conrelid = %s::regclass and k.contype = 'p'
            group by k.conname
        """, (full,))

        # Unique constraints
        info["unique_constraints"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as columns
            from pg_constraint k
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            where k.conrelid = %s::regclass and k.contype = 'u'
            group by k.conname
        """, (full,))

        # Check constraints (text of expression)
        info["check_constraints"] = q(cur, """
            select k.conname as name,
                   pg_get_constraintdef(k.oid) as definition
            from pg_constraint k
            where k.conrelid = %s::regclass and k.contype = 'c'
            order by k.conname
        """, (full,))

        # Foreign keys (outgoing)
        info["foreign_keys"] = q(cur, """
            select k.conname as name,
                   array_agg(a.attname order by u.ord) as local_columns,
                   rn.nspname as ref_schema,
                   rc.relname as ref_table,
                   array_agg(ra.attname order by u.ord) as ref_columns,
                   k.confdeltype as on_delete,
                   k.confupdtype as on_update
            from pg_constraint k
            join pg_class rc on rc.oid = k.confrelid
            join pg_namespace rn on rn.oid = rc.relnamespace
            cross join lateral unnest(k.conkey) with ordinality as u(attnum, ord)
            join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum
            join pg_attribute ra on ra.attrelid = k.confrelid and ra.attnum = k.confkey[u.ord]
            where k.conrelid = %s::regclass and k.contype = 'f'
            group by k.conname, rc.relname, rn.nspname, k.confdeltype, k.confupdtype
            order by k.conname
        """, (full,))

        # Indexes
        info["indexes"] = q(cur, """
            select i.relname as name,
                   am.amname as using,
                   ix.indisunique as is_unique,
                   ix.indisprimary as is_pk,
                   ix.indisvalid as is_valid,
                   pg_get_indexdef(ix.indexrelid) as definition,
                   array_agg(a.attname order by u.ord) filter (where a.attname is not null) as columns,
                   ix.indpred is not null as is_partial,
                   pg_get_expr(ix.indpred, ix.indrelid) as partial_predicate
            from pg_index ix
            join pg_class i on i.oid = ix.indexrelid
            join pg_class c on c.oid = ix.indrelid
            join pg_am am on am.oid = i.relam
            left join lateral unnest(ix.indkey) with ordinality as u(attnum, ord) on true
            left join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = u.attnum
            where c.oid = %s::regclass
            group by i.relname, am.amname, ix.indisunique, ix.indisprimary, ix.indisvalid,
                     pg_get_indexdef(ix.indexrelid), ix.indpred, ix.indrelid
            order by i.relname
        """, (full,))

        # Triggers
        info["triggers"] = q(cur, """
            select t.tgname as name,
                   pg_get_triggerdef(t.oid) as definition,
                   t.tgenabled as enabled,
                   t.tgtype as type_bits
            from pg_trigger t
            where t.tgrelid = %s::regclass and not t.tgisinternal
            order by t.tgname
        """, (full,))

        out["tables"].append(info)

    # Also count RLS coverage
    rls_count = sum(1 for t in out["tables"] if t["rls_enabled"])
    forced_count = sum(1 for t in out["tables"] if t["rls_forced"])
    out["summary"] = {
        "total_tables": len(out["tables"]),
        "tables_with_rls": rls_count,
        "tables_with_rls_forced": forced_count,
        "tables_without_rls": len(out["tables"]) - rls_count,
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"  Tables: {out['summary']['total_tables']}")
    print(f"  RLS enabled: {out['summary']['tables_with_rls']}")
    print(f"  RLS forced: {out['summary']['tables_with_rls_forced']}")
    print(f"  RLS NOT enabled: {out['summary']['tables_without_rls']}")
    conn.close()


if __name__ == "__main__":
    main()
