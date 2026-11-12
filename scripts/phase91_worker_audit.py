#!/usr/bin/env python3
"""
Phase 9.1 — Verify worker RPCs and notifications table column mapping.
"""
import os
from psycopg2 import connect

env = {}
with open('/home/z/my-project/netlodge/.env.local') as f:
    for line in f:
        if '=' in line and not line.strip().startswith('#'):
            k,v = line.strip().split('=',1)
            env[k] = v

DSN = env.get('DATABASE_URL','').replace('?pgbouncer=true','')
conn = connect(DSN, connect_timeout=15, sslmode='require')
cur = conn.cursor()

print("=== notifications table column names ===")
cur.execute("""
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema='public' and table_name='notifications'
order by ordinal_position
""")
for r in cur.fetchall(): print(' -', r)

print("\n=== notification_outbox status enum values ===")
cur.execute("""
select e.enumlabel from pg_enum e
join pg_type t on t.oid=e.enumtypid
join pg_namespace n on n.oid=t.typnamespace
where n.nspname='public' and t.typname='outbox_status'
order by e.enumsortorder
""")
for r in cur.fetchall(): print(' -', r[0])

print("\n=== Worker RPCs present ===")
cur.execute("""
select p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid)
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
  ('claim_outbox_events','complete_outbox_event','fail_outbox_event','recover_stalled_outbox_events')
order by p.proname
""")
for r in cur.fetchall(): print(' -', r[0], '(', r[1], ') ->', r[2])

print("\n=== Worker RPC definitions ===")
cur.execute("""
select p.proname, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
  ('claim_outbox_events','complete_outbox_event','fail_outbox_event','recover_stalled_outbox_events')
order by p.proname
""")
for r in cur.fetchall():
    print(f"\n--- {r[0]} ---")
    print(r[1][:2000])

print("\n=== notifications RLS ===")
cur.execute("""
select tablename, rowsecurity from pg_tables where schemaname='public' and tablename='notifications'
""")
print(cur.fetchall())

print("\n=== notifications policies ===")
cur.execute("""
select tablename, policyname, cmd, qual
from pg_policies where schemaname='public' and tablename='notifications'
""")
for r in cur.fetchall(): print(' -', r)

cur.close(); conn.close()
