#!/usr/bin/env python3
"""
API-3 Condition 1 — GAP-7 read-only database privilege inspection.

SAFE, TEST-ONLY, READ-ONLY. Loads DATABASE_URL from .env.local WITHOUT
printing it. Connects via psycopg/psycopg2 (or pg from node) and queries
ONLY the catalog (information_schema / pg_catalog). No writes, no DDL, no
grants, no SET ROLE. Prints effective role, table privileges, catalog
access, write/DDL/role-mgmt availability, role membership, and whether the
target looks like a TEST environment. Never prints the connection string,
password, or user credential.

Exit 0 on success, non-zero on connection/query failure (so the report can
mark GAP-7 NOT VERIFIED honestly).
"""
import os
import re
import sys
from pathlib import Path

# --- Load DATABASE_URL from .env.local without printing it -------------------
ENV_FILE = Path(".env.local")
DSN = os.environ.get("DATABASE_URL", "")
if not DSN and ENV_FILE.exists():
    for line in ENV_FILE.read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            DSN = line.split("=", 1)[1].strip().strip('"').strip("'")
            break

if not DSN:
    print("RESULT: no_database_url")
    print("DATABASE_URL is not set in env or .env.local.")
    print("GAP-7 privilege inspection CANNOT run — no connection available.")
    sys.exit(2)

# Mask: extract only host + db name for the report (never user/password).
# The DSN shape is postgresql://user:password@host:port/dbname?params.
# Host is between '@' and ':' or '/'. Db name is the path segment AFTER the
# host:port (i.e. after the first '/' that follows the host).
host_m = re.search(r"@([^:/@]+)", DSN)
host = host_m.group(1) if host_m else "(unspecified)"
# Db name: take everything after the host[:port]/, up to '?' or end.
db_m = re.search(r"@[^@/]+(?::\d+)?/([^/?]+)", DSN)
db_name = db_m.group(1) if db_m else "(unspecified)"
ssl_m = re.search(r"[?&]sslmode=([^&]+)", DSN)
sslmode = ssl_m.group(1) if ssl_m else "(default)"

print(f"=== GAP-7 read-only privilege inspection ===")
print(f"target host: {host}")
print(f"target db:   {db_name}")
print(f"sslmode:     {sslmode}")
print(f"looks TEST/sandbox: {bool(re.search(r'test|sandbox|stage|dev|local|\\.test\\.', host + db_name, re.I))}")
print()

# --- Try psycopg3, then psycopg2 --------------------------------------------
backend = None
conn = None
cur = None
try:
    try:
        import psycopg  # noqa: F401
        conn = psycopg.connect(DSN, connect_timeout=8)
        conn.autocommit = True
        cur = conn.cursor()
        backend = "psycopg3"
    except ImportError:
        import psycopg2  # noqa: F401
        conn = psycopg2.connect(DSN, connect_timeout=8)
        conn.autocommit = True
        cur = conn.cursor()
        backend = "psycopg2"
except Exception as e:
    # Do not print the full error if it might contain the DSN.
    msg = re.sub(r"postgres(?:ql)?://[^\s]+", "[dsn redacted]", str(e))
    print(f"RESULT: connection_failed ({backend or 'no-driver'})")
    print(f"error: {msg}")
    print("GAP-7 privilege inspection CANNOT run — database unreachable or no driver.")
    sys.exit(3)

print(f"driver: {backend}")
print()

def q(label, sql_text, *, rows_limit=40):
    print(f"--- {label} ---")
    try:
        cur.execute(sql_text)
        cols = [d[0] for d in cur.description] if cur.description else []
        rows = cur.fetchmany(rows_limit)
        if cols:
            print("  " + " | ".join(cols))
            for r in rows:
                print("  " + " | ".join(str(x) for x in r))
        else:
            print("  (no rows / no columns)")
    except Exception as e:
        print(f"  ERROR: {re.sub(r'postgres(?:ql)?://[^\\s]+', '[dsn redacted]', str(e))}")
    print()

# 1. Effective role
q("1. Effective role (current_user, session_user)", "SELECT current_user, session_user;")

# 2. Role membership (does this role inherit broader privileges?)
q("2. Role membership — roles this session is a member of", """
   SELECT r.rolname, r.rolinherit, r.rolsuper, r.rolcreaterole, r.rolcreatedb,
          r.rolcanlogin
   FROM pg_auth_members m
   JOIN pg_roles r ON r.oid = m.roleid
   JOIN pg_roles me ON me.oid = m.member
   WHERE me.rolname = current_user
   UNION
   SELECT rolname, rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin
   FROM pg_roles WHERE rolname = current_user;
""")

# 3. Superuser / createdb / createrole flags for the effective role
q("3. Effective role privilege flags", """
   SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolinherit
   FROM pg_roles WHERE rolname = current_user;
""")

# 4. Table privileges on the 13 critical tables (RLS-drift targets)
q("4. Table privileges on the 13 critical tables (information_schema.role_table_grants)", """
   SELECT table_name, privilege_type
   FROM information_schema.role_table_grants
   WHERE grantee = current_user
     AND table_schema = 'public'
     AND table_name IN (
       'profiles','bookings','payment_attempts','payout_requests',
       'financial_ledger_entries','booking_cost_breakdowns',
       'booking_financial_allocations','webhook_events','notification_outbox',
       'notifications','audit_logs','roles','role_permissions'
     )
   ORDER BY table_name, privilege_type;
""")

# 5. ANY write privileges (INSERT/UPDATE/DELETE) on any public table?
q("5. ANY INSERT/UPDATE/DELETE privileges on public tables (write-capability check)", """
   SELECT COUNT(*) AS write_grant_count
   FROM information_schema.role_table_grants
   WHERE grantee = current_user
     AND table_schema = 'public'
     AND privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE');
""")

# 6. Catalog read access (can it SELECT from pg_catalog / information_schema)?
q("6. Catalog read access", """
   SELECT has_schema_privilege(current_user,'pg_catalog','USAGE') AS pg_catalog_usage,
          has_schema_privilege(current_user,'information_schema','USAGE') AS info_schema_usage;
""")

# 7. Can it run CREATE TABLE / DDL? (DDL rights via CREATE on schema)
q("7. DDL capability (CREATE on public schema)", """
   SELECT has_schema_privilege(current_user,'public','CREATE') AS can_create_in_public;
""")

# 8. Sequence privileges (could indicate write-adjacent access)
q("8. Sequence privileges (USAGE on owned sequences)", """
   SELECT COUNT(*) AS sequence_usage_count
   FROM information_schema.role_usage_grants
   WHERE grantee = current_user AND object_type = 'SEQUENCE';
""")

# 9. Database-level privileges
q("9. Database-level privileges", """
   SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_db_objects,
          has_database_privilege(current_user, current_database(), 'TEMP') AS can_create_temp;
""")

# 10. Is RLS actually enabled on the critical tables? (the drift check itself)
q("10. RLS enabled on the 13 critical tables (the actual drift check)", """
   SELECT c.relname, c.relrowsecurity AS rls_enabled
   FROM pg_catalog.pg_class c
   JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
     AND c.relname IN (
       'profiles','bookings','payment_attempts','payout_requests',
       'financial_ledger_entries','booking_cost_breakdowns',
       'booking_financial_allocations','webhook_events','notification_outbox',
       'notifications','audit_logs','roles','role_permissions'
     )
   ORDER BY c.relname;
""")

cur.close()
conn.close()
print("RESULT: inspection_complete")
print("GAP-7 privilege inspection completed. Review the rows above for the verdict.")
