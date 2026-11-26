#!/usr/bin/env python3
"""Verify the target database is empty (no public-schema application objects)."""
import psycopg2, sys

def main():
    if len(sys.argv) < 2:
        print("Usage: verify_empty.py <DATABASE_URL>")
        return 1
    dsn = sys.argv[1]
    conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
    cur.execute("""
        select count(*) from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE'
    """)
    tables = cur.fetchone()[0]
    cur.execute("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'")
    functions = cur.fetchone()[0]
    cur.execute("select exists(select 1 from information_schema.tables where table_schema='supabase_migrations' and table_name='schema_migrations')")
    has_ledger = cur.fetchone()[0]
    conn.close()
    print(f"  Public tables: {tables}")
    print(f"  Public functions: {functions}")
    print(f"  Migration ledger exists: {has_ledger}")
    if tables == 0 and functions == 0:
        print("  PASS: Target is empty.")
        return 0
    else:
        print("  FAIL: Target is not empty (has public-schema objects).")
        return 1

if __name__ == '__main__':
    sys.exit(main())
