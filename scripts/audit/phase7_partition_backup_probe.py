#!/usr/bin/env python3
"""Phase 7 §13-16 — Partitioning assessment + backup/restore + monitoring probes.
Read-only. Collects:
  - Table growth candidates (audit_logs, security_events, payment_attempts,
    financial_ledger_entries, bookings, webhook_events) with sizes + row counts
  - Supabase backup capabilities (pg_dump availability, PITR indicators)
  - Database version + extensions (for restore compatibility)
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
out = {}

# 1. Partitioning candidates — current sizes + row counts
cur.execute("""
  select c.relname,
         pg_size_pretty(pg_total_relation_size(c.oid)) as total_size,
         c.reltuples::bigint as est_rows,
         (select count(*) from pg_stat_user_tables s where s.relname=c.relname and s.n_live_tup is not null) as has_stats
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and c.relname in ('audit_logs','security_events','payment_attempts',
                      'financial_ledger_entries','bookings','webhook_events',
                      'notification_outbox','notifications','verification_cases')
  order by pg_total_relation_size(c.oid) desc
""")
out["partitioning_candidates"] = cur.fetchall()
print("=== Partitioning candidates ===")
for r in out["partitioning_candidates"]:
    print(f"  {r[0]:35s} size={r[1]:>10s} est_rows={r[2]}")

# 2. Actual row counts (not estimates)
print("\n=== Actual row counts (COUNT) ===")
for tbl in ['audit_logs','security_events','payment_attempts','financial_ledger_entries',
            'bookings','webhook_events','notification_outbox','notifications',
            'verification_cases','verification_decisions','retention_runs']:
    try:
        cur.execute(f"select count(*) from public.{tbl}")
        cnt = cur.fetchone()[0]
        out[f"count_{tbl}"] = cnt
        print(f"  {tbl:35s} {cnt:>8} rows")
    except Exception as e:
        conn.rollback()
        out[f"count_{tbl}"] = f"ERROR: {e}"
        print(f"  {tbl:35s} ERROR: {e}")

# 3. Database version + extensions (restore compatibility)
cur.execute("select version()")
out["pg_version"] = cur.fetchone()[0]
print(f"\n=== PostgreSQL version ===\n  {out['pg_version'][:80]}")

cur.execute("select extname, extversion from pg_extension order by extname")
out["extensions"] = cur.fetchall()
print(f"\n=== Extensions ({len(out['extensions'])}) ===")
for r in out["extensions"]:
    print(f"  {r[0]:30s} {r[1]}")

# 4. Supabase backup indicators
# Check if we can see backup history (Supabase manages this server-side; we
# can only check what's queryable from the DB connection)
cur.execute("""
  select count(*) as has_pitr_tables
  from information_schema.tables
  where table_schema in ('pg_catalog','public')
    and table_name like '%backup%'
""")
out["backup_tables_visible"] = cur.fetchone()[0]

# 5. Check for replication slots (PITR indicator)
cur.execute("select slot_name, plugin, slot_type, active from pg_replication_slots")
out["replication_slots"] = cur.fetchall()
print(f"\n=== Replication slots (PITR indicator) ===")
if out["replication_slots"]:
    for r in out["replication_slots"]:
        print(f"  {r[0]} plugin={r[1]} type={r[2]} active={r[3]}")
else:
    print("  (none visible from pooler connection)")

# 6. Connection pooler info
cur.execute("select current_setting('server_version'), current_setting('max_connections')")
out["server_settings"] = cur.fetchone()

conn.close()

import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase7_partition_backup_probe.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase7_partition_backup_probe.json")
