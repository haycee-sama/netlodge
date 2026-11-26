#!/usr/bin/env python3
"""Fix-up: properly compute missing FK indexes.

The previous task_3_5_6_8_9.py query was bugged because it joined on pg_index
(1-to-many from FK to indexes), duplicating the column array. This script
re-runs the query correctly without that join, and updates task3_relationships.json.

Algorithm:
  For each FK constraint, check whether ANY index on the table has the FK's
  column list as a prefix of its key (per the standard PostgreSQL rule that
  multi-column indexes are usable for FK lookups on leading columns).
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/audit_evidence/task3_relationships.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    conn = db_connect.connect()
    cur = conn.cursor()

    # Use a CTE approach: build the list of FKs with their conkey arrays,
    # then check each FK against every index by comparing the index's first
    # N keys to the FK's N keys.
    missing = q(cur, """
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
                 indexrelid,
                 array(select v from unnest(indkey::int[]) with ordinality as u(v,ord) order by u.ord) as ikey,
                 indisvalid
          from pg_index
        )
        select fks.table_name,
               fks.conname as fk_name,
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

    # Also separately list the matching (covered) FKs for completeness
    covered = q(cur, """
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
                 indexrelid,
                 array(select v from unnest(indkey::int[]) with ordinality as u(v,ord) order by u.ord) as ikey,
                 indisvalid
          from pg_index
        )
        select fks.table_name,
               fks.conname as fk_name,
               (select array_agg(a.attname order by u.ord)
                from unnest(fks.fk_cols) with ordinality as u(attnum, ord)
                join pg_attribute a on a.attrelid = fks.conrelid and a.attnum = u.attnum) as fk_columns
        from fks
        where exists (
          select 1
          from idx_keys ik
          where ik.indrelid = fks.conrelid
            and ik.ikey[1:cardinality(fks.fk_cols)] = fks.fk_cols
            and ik.indisvalid
        )
        order by fks.table_name, fks.conname
    """)

    # Load existing file and update
    with open(OUT) as f:
        data = json.load(f)
    data["missing_fk_indexes"] = missing
    data["covered_fk_indexes"] = covered
    with open(OUT, 'w') as f:
        json.dump(data, f, indent=2, default=str)

    print(f"Missing FK indexes (corrected): {len(missing)}")
    print(f"Covered FK indexes: {len(covered)}")
    print(f"\nFirst 30 missing FK indexes:")
    for r in missing[:30]:
        print(f"  {r['table_name']:<35} {r['fk_name']:<45} {r['fk_columns']}")

    conn.close()


if __name__ == "__main__":
    main()
