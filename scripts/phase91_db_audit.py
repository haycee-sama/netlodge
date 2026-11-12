#!/usr/bin/env python3
"""
Phase 9.1 — Independent DB Catalog Audit
Verifies the actual TEST database state against the migration source.
"""
import os, sys
from psycopg2 import connect

env = {}
with open('/home/z/my-project/netlodge/.env.local') as f:
    for line in f:
        if '=' in line and not line.strip().startswith('#'):
            k,v = line.strip().split('=',1)
            env[k] = v

DB_PASSWORD = env.get('SUPABASE_DB_PASSWORD')
DB_HOST = f"db.{os.environ.get('NEXT_PUBLIC_SUPABASE_URL','').split('//')[-1].split('.')[0]}.supabase.co"
# Build DSN for Supabase pooler (port 6543) or direct (5432)
project_ref = env['NEXT_PUBLIC_SUPABASE_URL'].split('//')[-1].split('.')[0]
DSN = env.get('DATABASE_URL') or f"postgresql://postgres.{project_ref}:{DB_PASSWORD}@aws-0-eu-west-2.pooler.supabase.com:6543/postgres"
# strip pgbouncer param — psycopg2 with regular connect doesn't support it
if 'pgbouncer=true' in DSN:
    DSN = DSN.replace('?pgbouncer=true','').replace('&pgbouncer=true','').replace('pgbouncer=true&','')
print("Connecting to:", DSN.replace(DB_PASSWORD, '<redacted>'))

try:
    conn = connect(DSN, connect_timeout=15, sslmode='require')
except Exception as e:
    print("Pooler failed:", e)
    sys.exit(1)

cur = conn.cursor()

print("\n=== 1. Migration history (last 10) ===")
cur.execute("select version, name, statements from supabase_migrations.schema_migrations order by version desc limit 10")
for row in cur.fetchall():
    print(row[0], '|', (row[1] or '')[:60])

print("\n=== 2. Phase 9 tables ===")
cur.execute("""
select table_name from information_schema.tables
where table_schema='public' and table_name in
  ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
order by table_name
""")
tables = [r[0] for r in cur.fetchall()]
print("Found:", tables)
expected = ['conversation_read_state','conversations','messages','review_reports','review_responses','reviews']
missing = set(expected) - set(tables)
if missing: print("MISSING:", missing)

print("\n=== 3. Phase 9 enums ===")
cur.execute("""
select t.typname from pg_type t
join pg_namespace n on n.oid=t.typnamespace
where n.nspname='public' and t.typtype='e'
and t.typname in ('conversation_type','message_status','review_status','review_report_status')
order by t.typname
""")
for r in cur.fetchall(): print(' -', r[0])

print("\n=== 4. RLS enabled status ===")
cur.execute("""
select tablename, rowsecurity from pg_tables
where schemaname='public' and tablename in
  ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
order by tablename
""")
for r in cur.fetchall(): print(f" - {r[0]}: RLS={r[1]}")

print("\n=== 5. Policies ===")
cur.execute("""
select tablename, policyname, cmd, roles::text, qual
from pg_policies
where schemaname='public' and tablename in
  ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
order by tablename, policyname
""")
for r in cur.fetchall():
    print(f" - {r[0]}.{r[1]} ({r[2]}) to={r[3]}")

print("\n=== 6. Grants on Phase 9 tables ===")
cur.execute("""
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name in
  ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
order by table_name, grantee, privilege_type
""")
for r in cur.fetchall(): print(f" - {r[1]}.{r[2]} → {r[0]}")

print("\n=== 7. Phase 9 RPCs (SECURITY DEFINER) ===")
cur.execute("""
select p.proname, l.lanname, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
join pg_language l on l.oid=p.prolang
left join pg_aggregate a on a.aggfnoid=p.oid
where n.nspname='public' and p.proname in
  ('create_conversation','send_message','mark_conversation_read','submit_review','respond_to_review')
order by p.proname
""")
defs = {}
for r in cur.fetchall():
    defs[r[0]] = r[2]
    print(f" - {r[0]} (lang={r[1]})")
    # Check security definer in def
    if 'SECURITY DEFINER' in r[2]:
        print("    has SECURITY DEFINER: yes")
    else:
        print("    has SECURITY DEFINER: NO")

print("\n=== 8. Audit event type enum values ===")
cur.execute("""
select e.enumlabel from pg_enum e
join pg_type t on t.oid=e.enumtypid
join pg_namespace n on n.oid=t.typnamespace
where n.nspname='public' and t.typname='audit_event_type'
and e.enumlabel in ('message.sent','review.submitted','review.responded','review.reported','review.moderated')
order by e.enumsortorder
""")
for r in cur.fetchall(): print(' -', r[0])

print("\n=== 9. Permissions & role mapping for Phase 9 ===")
cur.execute("""
select p.code, p.category
from public.permissions p
where p.code in
  ('student.messaging.send','student.messaging.read','landlord.messaging.send','landlord.messaging.read',
   'agent.messaging.send','agent.messaging.read','student.reviews.submit','student.reviews.read',
   'landlord.reviews.respond','admin.reviews.moderate')
order by p.code
""")
perms = {r[0]: r[1] for r in cur.fetchall()}
for k,v in perms.items(): print(f" - {k} [{v}]")

cur.execute("""
select r.name, p.code
from public.role_permissions rp
join public.roles r on r.id=rp.role_id
join public.permissions p on p.id=rp.permission_id
where p.code in
  ('student.messaging.send','student.messaging.read','landlord.messaging.send','landlord.messaging.read',
   'agent.messaging.send','agent.messaging.read','student.reviews.submit','student.reviews.read',
   'landlord.reviews.respond','admin.reviews.moderate')
order by r.name, p.code
""")
print("\nRole mapping:")
for r in cur.fetchall(): print(f" - {r[0]} → {r[1]}")

print("\n=== 10. Row counts (Phase 9 tables, sanity) ===")
for t in ['conversations','messages','conversation_read_state','reviews','review_responses','review_reports']:
    cur.execute(f"select count(*) from public.{t}")
    print(f" - {t}: {cur.fetchone()[0]} rows")

print("\n=== 11. Notification outbox event types present ===")
cur.execute("""
select event_type, status, count(*)
from public.notification_outbox
where event_type in ('message.sent','review.submitted','review.responded','review.reported','review.moderated')
group by 1,2 order by 1,2
""")
for r in cur.fetchall(): print(f" - {r[0]} [{r[1]}]: {r[2]}")

cur.close()
conn.close()
print("\nAudit complete.")
