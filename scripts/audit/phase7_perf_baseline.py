#!/usr/bin/env python3
"""Phase 7 §12 — Performance baseline audit.
Read-only. Collects:
  - Table sizes + row counts (top 20 by size)
  - pg_stat_user_tables: seq_scan, seq_tup_read, idx_scan, n_tup_ins/upd/del
  - pg_stat_user_indexes: idx_scan per index (zero-scan candidates)
  - Dead tuples + last_vacuum/last_analyze
  - FK index coverage re-audit (the F-002 count: 53 vs 56)
  - Redundant/overlapping indexes
  - pg_stat_statements (if available)
  - Long-running transactions + lock waits
All results saved to evidence/phase7_perf_baseline.json.
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
ident = db_connect.assert_test_db(conn)
out = {"project_ref": ident["project_ref"], "sections": {}}

# 1. Top 20 tables by total size (table + indexes)
cur.execute("""
  select c.relname,
         pg_size_pretty(pg_total_relation_size(c.oid)) as total_size,
         pg_size_pretty(pg_relation_size(c.oid)) as table_size,
         pg_size_pretty(pg_indexes_size(c.oid)) as index_size,
         c.reltuples::bigint as est_rows
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
  order by pg_total_relation_size(c.oid) desc
  limit 20
""")
out["sections"]["top_tables_by_size"] = cur.fetchall()
print("=== Top 20 tables by size ===")
for r in out["sections"]["top_tables_by_size"]:
    print(f"  {r[0]:40s} total={r[1]:>10s} table={r[2]:>10s} idx={r[3]:>10s} est_rows={r[4]}")

# 2. pg_stat_user_tables — seq scans vs index scans
cur.execute("""
  select relname,
         n_live_tup, n_dead_tup,
         seq_scan, seq_tup_read,
         idx_scan, idx_tup_fetch,
         last_vacuum, last_autovacuum, last_analyze, last_autoanalyze
  from pg_stat_user_tables
  where schemaname='public'
  order by seq_tup_read desc nulls last
  limit 25
""")
out["sections"]["table_stats"] = cur.fetchall()

# 3. Foreign-key index coverage re-audit (F-002)
# A FK column is "covered" if there's an index whose leading column is the FK column.
cur.execute("""
  with fk_cols as (
    select con.conname as fk_name,
           cl.relname as table_name,
           att.attname as column_name
    from pg_constraint con
    join pg_class cl on cl.oid = con.conrelid
    join pg_namespace n on n.oid = cl.relnamespace
    join unnest(con.conkey) with ordinality as k(attnum, ord) on true
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
    where n.nspname='public' and con.contype='f'
  ),
  fk_first_col as (
    select fk_name, table_name, column_name
    from (
      select fk_name, table_name, column_name,
             row_number() over (partition by fk_name order by ord) as rn
      from (
        select con.conname as fk_name, cl.relname as table_name,
               att.attname as column_name, k.ord
        from pg_constraint con
        join pg_class cl on cl.oid = con.conrelid
        join pg_namespace n on n.oid = cl.relnamespace
        join unnest(con.conkey) with ordinality as k(attnum, ord) on true
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
        where n.nspname='public' and con.contype='f'
      ) x
    ) y where rn = 1
  ),
  indexed_cols as (
    select distinct cl.relname as table_name, att.attname as column_name
    from pg_index i
    join pg_class cl on cl.oid = i.indrelid
    join pg_namespace n on n.oid = cl.relnamespace
    join pg_attribute att on att.attrelid = cl.oid and att.attnum = i.indkey[0]
    where n.nspname='public'
  )
  select
    (select count(*) from fk_first_col) as total_fk,
    (select count(*) from fk_first_col fc where exists (
       select 1 from indexed_cols ic
       where ic.table_name = fc.table_name and ic.column_name = fc.column_name
    )) as covered_fk,
    (select count(*) from fk_first_col fc where not exists (
       select 1 from indexed_cols ic
       where ic.table_name = fc.table_name and ic.column_name = fc.column_name
    )) as uncovered_fk
""")
fk_stats = cur.fetchone()
out["sections"]["fk_index_coverage"] = {
    "total_fk": fk_stats[0], "covered_fk": fk_stats[1], "uncovered_fk": fk_stats[2]
}
print(f"\n=== FK index coverage (F-002 re-audit) ===")
print(f"  Total FKs: {fk_stats[0]}, Covered: {fk_stats[1]}, Uncovered: {fk_stats[2]}")

# 3b. List the uncovered FKs
cur.execute("""
  with fk_first_col as (
    select fk_name, table_name, column_name from (
      select con.conname as fk_name, cl.relname as table_name,
             att.attname as column_name, row_number() over (partition by con.conname order by k.ord) as rn
      from pg_constraint con
      join pg_class cl on cl.oid = con.conrelid
      join pg_namespace n on n.oid = cl.relnamespace
      join unnest(con.conkey) with ordinality as k(attnum, ord) on true
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      where n.nspname='public' and con.contype='f'
    ) x where rn = 1
  ),
  indexed_cols as (
    select distinct cl.relname as table_name, att.attname as column_name
    from pg_index i
    join pg_class cl on cl.oid = i.indrelid
    join pg_namespace n on n.oid = cl.relnamespace
    join pg_attribute att on att.attrelid = cl.oid and att.attnum = i.indkey[0]
    where n.nspname='public'
  )
  select fc.fk_name, fc.table_name, fc.column_name
  from fk_first_col fc
  where not exists (
    select 1 from indexed_cols ic
    where ic.table_name = fc.table_name and ic.column_name = fc.column_name
  )
  order by fc.table_name, fc.fk_name
""")
out["sections"]["uncovered_fk_list"] = cur.fetchall()
print(f"  Uncovered FKs ({len(out['sections']['uncovered_fk_list'])}):")
for r in out["sections"]["uncovered_fk_list"][:15]:
    print(f"    {r[1]}.{r[2]} ({r[0]})")
if len(out["sections"]["uncovered_fk_list"]) > 15:
    print(f"    ... and {len(out['sections']['uncovered_fk_list'])-15} more")

# 4. Zero-scan indexes (candidates for review — NOT auto-drop)
cur.execute("""
  select schemaname, relname, indexrelname,
         idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) as index_size
  from pg_stat_user_indexes
  where schemaname='public' and idx_scan = 0
    and indexrelname not like '%_pkey'
    and indexrelname not like '%_key'
  order by pg_relation_size(indexrelid) desc
  limit 20
""")
out["sections"]["zero_scan_indexes"] = cur.fetchall()
print(f"\n=== Zero-scan non-constraint indexes (top 20 by size) ===")
for r in out["sections"]["zero_scan_indexes"]:
    print(f"  {r[1]}.{r[2]:45s} scans={r[3]} size={r[4]}")

# 5. Redundant indexes (same table, same leading column, multiple indexes)
cur.execute("""
  select cl.relname, att.attname,
         array_agg(i_i.relname order by i_i.relname) as indexes
  from pg_index i
  join pg_class cl on cl.oid = i.indrelid
  join pg_class i_i on i_i.oid = i.indexrelid
  join pg_namespace n on n.oid = cl.relnamespace
  join pg_attribute att on att.attrelid = cl.oid and att.attnum = i.indkey[0]
  where n.nspname='public' and not i.indisunique and not i.indisprimary
  group by cl.relname, att.attname
  having count(*) > 1
  order by cl.relname
""")
out["sections"]["redundant_index_groups"] = cur.fetchall()
print(f"\n=== Redundant index groups (same leading col, >1 non-unique index) ===")
for r in out["sections"]["redundant_index_groups"]:
    print(f"  {r[0]}.{r[1]}: {r[2]}")

# 6. Dead tuples (bloat indicator)
cur.execute("""
  select relname, n_live_tup, n_dead_tup,
         round(n_dead_tup::numeric / nullif(n_live_tup,0) * 100, 2) as dead_pct,
         last_vacuum, last_autovacuum
  from pg_stat_user_tables
  where schemaname='public' and n_dead_tup > 0
  order by n_dead_tup desc
  limit 15
""")
out["sections"]["dead_tuples"] = cur.fetchall()
print(f"\n=== Dead tuples (top 15) ===")
for r in out["sections"]["dead_tuples"]:
    print(f"  {r[0]:40s} live={r[1]:>8} dead={r[2]:>6} ({r[3]}%) last_vac={r[4]}")

# 7. Long-running transactions + lock waits
cur.execute("""
  select pid, now() - xact_start as xact_duration, state, wait_event_type, wait_event,
         left(query, 80) as query_head
  from pg_stat_activity
  where state <> 'idle' and now() - xact_start > interval '30 seconds'
  order by xact_start
""")
out["sections"]["long_running_txns"] = cur.fetchall()
print(f"\n=== Long-running transactions (>30s, non-idle) ===")
for r in out["sections"]["long_running_txns"]:
    print(f"  pid={r[0]} dur={r[1]} state={r[2]} wait={r[3]}/{r[4]}")
    print(f"    query: {r[5]}")

# 8. pg_stat_statements availability + top slow queries
cur.execute("select exists(select 1 from pg_extension where extname='pg_stat_statements')")
has_pss = cur.fetchone()[0]
out["sections"]["pg_stat_statements_available"] = has_pss
print(f"\n=== pg_stat_statements available: {has_pss} ===")
if has_pss:
    cur.execute("""
      select calls, round(total_exec_time::numeric, 1) as total_ms,
             round(mean_exec_time::numeric, 2) as mean_ms,
             rows, left(query, 100) as query_head
      from pg_stat_statements
      where query not ilike '%pg_stat%' and query not ilike '%pg_catalog%'
      order by total_exec_time desc
      limit 10
    """)
    out["sections"]["top_slow_queries"] = cur.fetchall()
    for r in out["sections"]["top_slow_queries"]:
        print(f"  calls={r[0]} total={r[1]}ms mean={r[2]}ms rows={r[3]}")
        print(f"    {r[4]}")

# 9. Total table + index size summary
cur.execute("""
  select pg_size_pretty(sum(pg_total_relation_size(c.oid))) as total_db_size,
         pg_size_pretty(sum(pg_relation_size(c.oid))) as total_table_size,
         pg_size_pretty(sum(pg_indexes_size(c.oid))) as total_index_size,
         count(*) as table_count
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
""")
summary = cur.fetchone()
out["sections"]["size_summary"] = {
    "total_db_size": summary[0], "total_table_size": summary[1],
    "total_index_size": summary[2], "table_count": summary[3]
}
print(f"\n=== Size summary ===")
print(f"  Tables: {summary[3]}, Total: {summary[0]}, Tables: {summary[1]}, Indexes: {summary[2]}")

conn.close()

import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase7_perf_baseline.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase7_perf_baseline.json")
