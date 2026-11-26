#!/usr/bin/env python3
"""Phase 10 — Workstream F (v2): corrected migration history reconciliation.

Supabase CLI records migration versions as the full filename stem (e.g.
'0000_reset_baseline', '0013a_identity_catalogue_rls'), NOT short version
numbers. This script compares using the same stem format.
"""
import psycopg2, json, os, re

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
TEST_DSN = "postgresql://postgres.mmepornkpjfuvsmbzrlg:1234567890Agucollins20@aws-0-eu-west-2.pooler.supabase.com:5432/postgres"
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"

# Committed forward migration stems (filename without .sql)
committed_stems = set()
committed_files = {}
for f in sorted(os.listdir(MIGRATIONS_DIR)):
    if f.endswith('.sql') and 'rollback' not in f.lower():
        stem = f.replace('.sql', '')
        committed_stems.add(stem)
        committed_files[stem] = f

def get_ledger(dsn):
    try:
        conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
        cur.execute("select version, statements, name from supabase_migrations.schema_migrations order by version")
        rows = cur.fetchall()
        conn.close()
        return rows
    except Exception as e:
        print(f"  ERROR: {e}")
        return []

print("=== Workstream F (v2): Corrected Migration History Reconciliation ===\n")

test_ledger = get_ledger(TEST_DSN)
fresh_ledger = get_ledger(FRESH_DSN)
test_stems = {r[0] for r in test_ledger}
fresh_stems = {r[0] for r in fresh_ledger}

print(f"TEST ledger entries:          {len(test_ledger)}")
print(f"fresh-install ledger entries: {len(fresh_ledger)}")
print(f"Committed forward files:      {len(committed_stems)}")
print()

# TEST vs committed (using stems)
test_only = test_stems - committed_stems
committed_only = committed_stems - test_stems
both = test_stems & committed_stems

print(f"--- TEST vs committed (stem comparison) ---")
print(f"  In both TEST + committed:        {len(both)}")
print(f"  In TEST but NOT committed:       {len(test_only)}")
for v in sorted(test_only)[:30]:
    entry = next(r for r in test_ledger if r[0] == v)
    print(f"    {v}  (name={entry[2]})")
print(f"  Committed but NOT in TEST:       {len(committed_only)}")
for v in sorted(committed_only)[:30]:
    print(f"    {v}  ({committed_files[v]})")

# fresh-install vs committed
print(f"\n--- fresh-install vs committed (stem comparison) ---")
fresh_only = fresh_stems - committed_stems
committed_only_fresh = committed_stems - fresh_stems
print(f"  In both fresh + committed:      {len(fresh_stems & committed_stems)}")
print(f"  In fresh but NOT committed:     {len(fresh_only)}")
for v in fresh_only: print(f"    {v}")
print(f"  Committed but NOT in fresh:     {len(committed_only_fresh)}")
print(f"  (Expected: 117 — Phase 9 used psql, only 0000 baseline recorded)")

# TEST ledger duplicate check
from collections import Counter
test_dups = [v for v, c in Counter([r[0] for r in test_ledger]).items() if c > 1]
print(f"\nTEST duplicate versions: {len(test_dups)}")

# Statements column analysis (some entries may have NULL statements)
test_null_stmts = sum(1 for r in test_ledger if r[1] is None)
print(f"TEST entries with NULL statements: {test_null_stmts}")

reconciliation = {
    'test_ledger_count': len(test_ledger),
    'fresh_install_ledger_count': len(fresh_ledger),
    'committed_file_count': len(committed_stems),
    'test_in_both': len(both),
    'test_only_orphaned': sorted(test_only),
    'committed_only_not_in_test': sorted(committed_only),
    'fresh_only_orphaned': sorted(fresh_only),
    'committed_only_not_in_fresh': sorted(committed_only_fresh),
    'test_duplicates': test_dups,
    'test_null_statements': test_null_stmts,
    'note': 'Phase 9 fresh-install used psql directly — only 0000 baseline in ledger. Workstream D fixes this via Supabase CLI for the Phase 10 final replay.',
}
with open(f'{EVIDENCE}/migration_history_reconciliation.json', 'w') as f:
    json.dump(reconciliation, f, indent=2)
print(f"\nEvidence: {EVIDENCE}/migration_history_reconciliation.json")
