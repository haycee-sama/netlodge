#!/usr/bin/env python3
"""Verify zero application records after fresh install.

Dynamically discovers all application tables and confirms every one has
zero rows. Excludes platform metadata (storage.buckets) and migration
bookkeeping (supabase_migrations.schema_migrations).
"""
import psycopg2, sys, json

def main():
    if len(sys.argv) < 2:
        print("Usage: verify_zero_seed.py <DATABASE_URL>")
        return 1
    dsn = sys.argv[1]
    conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
    cur.execute("""
        select table_name from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE'
        order by table_name
    """)
    tables = [r[0] for r in cur.fetchall()]
    tables_with_rows = []
    total_rows = 0
    for tbl in tables:
        cur.execute(f"select count(*) from public.{tbl}")
        cnt = cur.fetchone()[0]
        total_rows += cnt
        if cnt > 0:
            tables_with_rows.append((tbl, cnt))
    # Storage buckets (platform metadata, not app data)
    try:
        cur.execute("select count(*) from storage.buckets")
        bucket_count = cur.fetchone()[0]
    except Exception:
        bucket_count = 'N/A'
    # Migration ledger (bookkeeping)
    cur.execute("select count(*) from supabase_migrations.schema_migrations")
    ledger_rows = cur.fetchone()[0]
    conn.close()
    print(f"  Application tables: {len(tables)}")
    print(f"  Tables with rows: {len(tables_with_rows)}")
    print(f"  Total application rows: {total_rows}")
    print(f"  Storage buckets (platform metadata): {bucket_count}")
    print(f"  Migration ledger rows (bookkeeping): {ledger_rows}")
    if len(tables_with_rows) == 0:
        print("  PASS: All application tables contain zero rows.")
        return 0
    else:
        print("  FAIL: Application data was seeded:")
        for tbl, cnt in tables_with_rows:
            print(f"    {tbl}: {cnt} rows")
        return 1

if __name__ == '__main__':
    sys.exit(main())
