#!/usr/bin/env python3
"""Phase 10 — Workstream F: Migration history reconciliation.

Compare migration ledger in:
  - TEST DB (mmepornkpjfuvsmbzrlg) — 124 rows
  - fresh-install DB (bwllicrjqhzytxiikxgx) — 1 row
against the committed migration files.

Identify: missing files, orphaned ledger entries, duplicate versions,
manually applied migrations, untracked schema changes.
"""
import psycopg2, json, os, re

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
TEST_DSN = "postgresql://postgres.mmepornkpjfuvsmbzrlg:1234567890Agucollins20@aws-0-eu-west-2.pooler.supabase.com:5432/postgres"
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"

# Get committed migration versions
committed_files = sorted(f for f in os.listdir(MIGRATIONS_DIR)
                         if f.endswith('.sql') and 'rollback' not in f.lower())
committed_versions = {}
for f in committed_files:
    m = re.match(r'(\d+[a-z]*)_(.*)\.sql', f)
    if m:
        committed_versions[m.group(1)] = f
# Also include non-numbered (phase2/phase3 test scripts)
for f in committed_files:
    if not re.match(r'\d+', f):
        committed_versions[f.replace('.sql','')] = f

def get_ledger(dsn, label):
    """Return list of (version, statements, name) from migration ledger."""
    try:
        conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
        cur.execute("select version, statements, name from supabase_migrations.schema_migrations order by version")
        rows = cur.fetchall()
        conn.close()
        return rows
    except Exception as e:
        print(f"  {label}: ERROR — {e}")
        return []

print("=== Workstream F: Migration History Reconciliation ===\n")

# 1. TEST ledger
test_ledger = get_ledger(TEST_DSN, "TEST")
print(f"TEST ledger: {len(test_ledger)} entries")
test_versions = {r[0] for r in test_ledger}

# 2. fresh-install ledger
fresh_ledger = get_ledger(FRESH_DSN, "fresh-install")
print(f"fresh-install ledger: {len(fresh_ledger)} entries")
fresh_versions = {r[0] for r in fresh_ledger}

# 3. Committed versions
print(f"Committed migration files: {len(committed_versions)} versions")

# 4. Compare TEST vs committed
print("\n--- TEST vs committed ---")
test_only = test_versions - set(committed_versions.keys())
committed_only_test = set(committed_versions.keys()) - test_versions
print(f"  In TEST ledger but NOT committed: {len(test_only)}")
for v in sorted(test_only)[:20]:
    # Find the ledger entry
    entry = next(r for r in test_ledger if r[0] == v)
    print(f"    {v}: {entry[2] or '(no name)'}")
print(f"  Committed but NOT in TEST ledger: {len(committed_only_test)}")
for v in sorted(committed_only_test)[:20]:
    print(f"    {v}: {committed_versions[v]}")

# 5. Check for duplicate versions in TEST ledger
from collections import Counter
test_dup = [v for v, c in Counter(test_versions).items() if c > 1]
print(f"\n  Duplicate versions in TEST ledger: {len(test_dup)}")
for v in test_dup[:5]:
    print(f"    {v}")

# 6. fresh-install ledger analysis (should be sparse — psql replay)
print("\n--- fresh-install vs committed ---")
fresh_only = fresh_versions - set(committed_versions.keys())
print(f"  In fresh-install ledger but NOT committed: {len(fresh_only)}")
for v in sorted(fresh_only)[:10]:
    print(f"    {v}")
print(f"  fresh-install ledger entries: {[r[0] for r in fresh_ledger]}")
print(f"  (Phase 9 used psql directly — only 0000 baseline recorded; this is the known gap Workstream D fixes)")

# 7. TEST ledger entries with version numbers that DON'T match committed file naming
print("\n--- TEST ledger version-format analysis ---")
weird_versions = []
for r in test_ledger:
    v = r[0]
    # Valid formats: NNNN, NNNNa/b/c, or phaseN_...
    if not re.match(r'^\d+[a-z]?$', v) and not re.match(r'^phase\d', v):
        weird_versions.append((v, r[2]))
print(f"  Non-standard version strings in TEST ledger: {len(weird_versions)}")
for v, name in weird_versions[:10]:
    print(f"    {v}: {name}")

# 8. Summary stats
print("\n=== Reconciliation summary ===")
print(f"TEST ledger entries:        {len(test_ledger)}")
print(f"Committed forward files:    {len(committed_versions)}")
print(f"TEST-only (orphaned):       {len(test_only)}")
print(f"Committed-only (unapplied): {len(committed_only_test)}")
print(f"fresh-install ledger:       {len(fresh_ledger)} (Phase 9 psql replay — known sparse)")

reconciliation = {
    'test_ledger_count': len(test_ledger),
    'committed_file_count': len(committed_versions),
    'test_only_orphaned': sorted(test_only),
    'committed_only_unapplied_in_test': sorted(committed_only_test),
    'fresh_install_ledger': [r[0] for r in fresh_ledger],
    'test_duplicate_versions': test_dup,
    'weird_versions': weird_versions,
}
with open(f'{EVIDENCE}/migration_history_reconciliation.json', 'w') as f:
    json.dump(reconciliation, f, indent=2, default=str)
print(f"\nEvidence: {EVIDENCE}/migration_history_reconciliation.json")
