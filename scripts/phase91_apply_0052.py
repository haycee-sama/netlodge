#!/usr/bin/env python3
"""Apply migration 0052 to TEST DB and verify."""
import os, sys
from psycopg2 import connect

env = {}
with open('/home/z/my-project/netlodge/.env.local') as f:
    for line in f:
        if '=' in line and not line.strip().startswith('#'):
            k,v = line.strip().split('=',1)
            env[k] = v

DSN = env['DATABASE_URL'].replace('?pgbouncer=true','')
print("Connecting to:", DSN.replace(env.get('SUPABASE_DB_PASSWORD',''),'<redacted>'))
conn = connect(DSN, connect_timeout=15, sslmode='require')
conn.autocommit = False
cur = conn.cursor()

migration_sql = open('/home/z/my-project/netlodge/supabase/migrations/0052_phase91_backend_remediation.sql').read()

# Confirm we're on TEST project only
cur.execute("select current_setting('app.name', true)")
print("app.name:", cur.fetchone())

# Apply migration
print("\n=== Applying migration 0052 ===")
try:
    cur.execute(migration_sql)
    # Record in supabase_migrations
    cur.execute("""
        insert into supabase_migrations.schema_migrations (version, name, statements)
        values ('0052', '0052_phase91_backend_remediation', %s)
        on conflict (version) do nothing
    """, (migration_sql[:1000],))
    conn.commit()
    print("Applied.")
except Exception as e:
    conn.rollback()
    print("FAILED:", e)
    sys.exit(1)

# Verify
print("\n=== Verification ===")
cur.execute("""
select p.proname from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
  ('send_message','report_review','moderate_review','resolve_review_report')
order by p.proname
""")
for r in cur.fetchall(): print(' - RPC:', r[0])

cur.execute("""
select code from public.permissions where code = 'student.reviews.report'
""")
print(' - permission:', cur.fetchall())

cur.execute("""
select r.name, p.code
from public.role_permissions rp
join public.roles r on r.id=rp.role_id
join public.permissions p on p.id=rp.permission_id
where p.code='student.reviews.report'
""")
print(' - role mappings:', cur.fetchall())

cur.execute("""
select indexname from pg_indexes
where schemaname='public' and tablename='review_reports'
  and indexname='review_reports_pending_unique'
""")
print(' - unique index:', cur.fetchall())

cur.execute("""
select count(*) from pg_policies
where schemaname='public' and tablename in
  ('conversations','messages','conversation_read_state','reviews','review_responses','review_reports')
""")
print(' - total Phase 9 policies:', cur.fetchone()[0])

cur.execute("select version from supabase_migrations.schema_migrations order by version desc limit 3")
print(' - last 3 migrations:', [r[0] for r in cur.fetchall()])

cur.close(); conn.close()
print("\nDone.")
