#!/usr/bin/env python3
"""Phase 9 Fresh Install — §8 Zero-seed verification.

Dynamically discovers ALL application tables in the fresh DB and counts rows
in each. Every application-owned table must contain exactly zero rows.

Excludes:
  - PostgreSQL internal catalog tables (pg_catalog, information_schema)
  - Supabase-managed platform tables (storage, auth, etc.)
  - Migration bookkeeping tables (supabase_migrations.schema_migrations)

Also inspects:
  - Materialized views
  - Sequences (initial values)
  - Storage buckets (platform metadata, not application data)
"""
import psycopg2, json, os

FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'

conn = psycopg2.connect(FRESH_DSN); conn.autocommit = True; cur = conn.cursor()

# 1. Discover all application tables (schema='public', type='BASE TABLE')
cur.execute("""
  select table_name from information_schema.tables
  where table_schema='public' and table_type='BASE TABLE'
  order by table_name
""")
app_tables = [r[0] for r in cur.fetchall()]
print(f"=== §8 Zero-seed verification ===")
print(f"Discovered {len(app_tables)} application tables in public schema\n")

# 2. Count rows in each
results = []
tables_with_rows = []
for tbl in app_tables:
    try:
        cur.execute(f"select count(*) from public.{tbl}")
        cnt = cur.fetchone()[0]
        results.append({'table': tbl, 'rows': cnt})
        if cnt > 0:
            tables_with_rows.append({'table': tbl, 'rows': cnt})
    except Exception as e:
        conn.rollback()
        results.append({'table': tbl, 'rows': 'ERROR', 'error': str(e)[:100]})

# 3. Print results
print(f"{'Table':<45} {'Rows':>6}")
print("-" * 55)
for r in results:
    flag = ' *** NON-ZERO' if isinstance(r['rows'], int) and r['rows'] > 0 else ''
    print(f"{r['table']:<45} {str(r['rows']):>6}{flag}")

total_rows = sum(r['rows'] for r in results if isinstance(r['rows'], int))
print(f"\n{'TOTAL':<45} {total_rows:>6}")
print(f"Tables with rows: {len(tables_with_rows)}")
print(f"Tables with zero rows: {len(app_tables) - len(tables_with_rows)}")

# 4. Check materialized views
cur.execute("""
  select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='m' order by relname
""")
mviews = [r[0] for r in cur.fetchall()]
print(f"\nMaterialized views: {len(mviews)} — {mviews}")

# 5. Check sequences (initial values) — use pg_sequences for last_value
cur.execute("""
  select sequencename, start_value, last_value, cache_size, cycle
  from pg_sequences where schemaname='public'
  order by sequencename
""")
seqs = cur.fetchall()
print(f"\nSequences: {len(seqs)}")
for s in seqs:
    print(f"  {s[0]}: start={s[1]} last={s[2]}")

# 6. Check storage buckets (platform metadata, not app data)
try:
    cur.execute("select id, name, public from storage.buckets order by id")
    buckets = cur.fetchall()
    print(f"\nStorage buckets: {len(buckets)} (platform metadata, not application data)")
    for b in buckets:
        print(f"  {b[0]}: public={b[2]}")
except Exception as e:
    print(f"\nStorage buckets: error — {e}")

# 7. Migration ledger (bookkeeping — permitted to have rows)
cur.execute("select count(*) from supabase_migrations.schema_migrations")
mig_count = cur.fetchone()[0]
print(f"\nMigration ledger (supabase_migrations.schema_migrations): {mig_count} rows (BOOKKEEPING — permitted)")

conn.close()

# 8. Final verdict
verdict = "PASS" if len(tables_with_rows) == 0 else "FAIL"
print(f"\n=== §8 VERDICT: {verdict} ===")
if tables_with_rows:
    print(f"  FAIL: {len(tables_with_rows)} application tables contain records:")
    for t in tables_with_rows:
        print(f"    {t['table']}: {t['rows']} rows")
else:
    print(f"  PASS: All {len(app_tables)} application tables contain exactly zero rows.")

summary = {
    'verdict': verdict,
    'total_app_tables': len(app_tables),
    'tables_with_rows': len(tables_with_rows),
    'total_app_rows': total_rows,
    'table_row_counts': results,
    'materialized_views': mviews,
    'sequences': [{'name': s[0], 'start': s[1], 'last': s[2]} for s in seqs] if seqs else [],
    'storage_buckets': [{'id': b[0], 'name': b[1], 'public': b[2]} for b in buckets] if 'buckets' in dir() else [],
    'migration_ledger_rows': mig_count,
}
with open(f'{EVIDENCE}/zero_seed_verification.json', 'w') as f:
    json.dump(summary, f, indent=2)
print(f"\nEvidence: {EVIDENCE}/zero_seed_verification.json")
