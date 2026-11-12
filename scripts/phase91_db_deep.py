#!/usr/bin/env python3
"""
Phase 9.1 — Deep verification of security properties.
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

print("=== A. Default privileges for authenticated role ===")
cur.execute("""
select n.nspname as schema,
       pg_get_userbyid(d.defaclrole) as grantor,
       d.defaclobjtype as obj_type,
       (aclexplode(d.defaclacl)).grantee::regrole::text as grantee,
       (aclexplode(d.defaclacl)).privilege_type as priv
from pg_default_acl d
join pg_namespace n on n.oid=d.defaclnamespace
where n.nspname='public'
limit 60
""")
for r in cur.fetchall():
    print(' -', r)

print("\n=== B. Grants via 'public' role on Phase 9 tables ===")
cur.execute("""
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public'
  and table_name in ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
  and grantee='public'
order by table_name, privilege_type
""")
for r in cur.fetchall():
    print(' -', r)

print("\n=== C. RPC execution grants ===")
cur.execute("""
select routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema='public'
  and routine_name in ('create_conversation','send_message','mark_conversation_read','submit_review','respond_to_review')
order by routine_name, grantee
""")
for r in cur.fetchall():
    print(' -', r)

print("\n=== D. RPC definitions (full) ===")
cur.execute("""
select p.proname, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
  ('create_conversation','send_message','mark_conversation_read','submit_review','respond_to_review')
order by p.proname
""")
defs = {}
for r in cur.fetchall():
    defs[r[0]] = r[1]

# Save full definitions to a file
with open('/tmp/phase91_rpc_defs.sql','w') as f:
    for name, d in defs.items():
        f.write(f"-- ===== {name} =====\n{d}\n\n")

print("(saved to /tmp/phase91_rpc_defs.sql)")

print("\n=== E. has_active_assignment, owns_property, self_profile_id ===")
cur.execute("""
select p.proname, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in ('has_active_assignment','owns_property','self_profile_id','is_account_active','has_permission')
""")
for r in cur.fetchall():
    with open(f'/tmp/phase91_fn_{r[0]}.sql','w') as f:
        f.write(r[1])
    print(f" - saved {r[0]} definition")

print("\n=== F. notification_outbox schema ===")
cur.execute("""
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name='notification_outbox'
order by ordinal_position
""")
for r in cur.fetchall(): print(' -', r)

print("\n=== G. notification_outbox indexes/constraints ===")
cur.execute("""
select indexname, indexdef from pg_indexes
where schemaname='public' and tablename='notification_outbox'
""")
for r in cur.fetchall(): print(' -', r[0])

cur.execute("""
select conname, contype, pg_get_constraintdef(oid)
from pg_constraint
where connamespace = (select oid from pg_namespace where nspname='public')
  and conrelid = 'public.notification_outbox'::regclass
""")
for r in cur.fetchall(): print(' - constraint:', r[0], '|', r[2])

print("\n=== H. notifications table schema ===")
cur.execute("""
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema='public' and table_name='notifications'
order by ordinal_position
""")
for r in cur.fetchall(): print(' -', r)

print("\n=== I. notification_preferences ===")
cur.execute("""
select column_name, data_type
from information_schema.columns
where table_schema='public' and table_name='notification_preferences'
order by ordinal_position
""")
for r in cur.fetchall(): print(' -', r)

cur.close(); conn.close()
print("\nDone.")
