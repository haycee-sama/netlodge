#!/usr/bin/env python3
"""Apply migration 0053 to TEST DB and verify."""
import os, sys
from psycopg2 import connect

env = {}
with open('/home/z/my-project/netlodge/.env.local') as f:
    for line in f:
        if '=' in line and not line.strip().startswith('#'):
            k,v = line.strip().split('=',1)
            env[k] = v

DSN = env['DATABASE_URL'].replace('?pgbouncer=true','')
conn = connect(DSN, connect_timeout=15, sslmode='require')
conn.autocommit = False
cur = conn.cursor()

migration_sql = open('/home/z/my-project/netlodge/supabase/migrations/0053_phase91_audit_log_fix.sql').read()

print("=== Applying migration 0053 ===")
try:
    cur.execute(migration_sql)
    cur.execute("""
        insert into supabase_migrations.schema_migrations (version, name, statements)
        values ('0053', '0053_phase91_audit_log_fix', %s)
        on conflict (version) do nothing
    """, (migration_sql[:1000],))
    conn.commit()
    print("Applied.")
except Exception as e:
    conn.rollback()
    print("FAILED:", e)
    sys.exit(1)

# Verify
cur.execute("select version from supabase_migrations.schema_migrations order by version desc limit 3")
print('last 3 migrations:', [r[0] for r in cur.fetchall()])

cur.close(); conn.close()
print("Done.")
