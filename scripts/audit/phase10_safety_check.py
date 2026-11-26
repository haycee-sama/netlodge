#!/usr/bin/env python3
"""Phase 10 safety: verify fresh-install + TEST DB state before any changes."""
import psycopg2, sys

FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
TEST_DSN = "postgresql://postgres.mmepornkpjfuvsmbzrlg:1234567890Agucollins20@aws-0-eu-west-2.pooler.supabase.com:5432/postgres"

def check(label, dsn):
    try:
        conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
        cur.execute("select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")
        tables = cur.fetchone()[0]
        cur.execute("select count(*) from supabase_migrations.schema_migrations")
        ledger = cur.fetchone()[0]
        print(f"  {label}: {tables} public tables, {ledger} migration ledger rows")
        conn.close()
        return True
    except Exception as e:
        print(f"  {label}: ERROR — {str(e)[:100]}")
        return False

print("=== Phase 10 safety verification ===")
ok1 = check("fresh-install (bwllicrjqhzytxiikxgx)", FRESH_DSN)
ok2 = check("TEST (mmepornkpjfuvsmbzrlg)", TEST_DSN)
print()
sys.exit(0 if ok1 and ok2 else 1)
