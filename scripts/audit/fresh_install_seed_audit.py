#!/usr/bin/env python3
"""Phase 9 Fresh Install — §5 Migration seed-statement audit.

Inspects every forward migration SQL file for:
  - INSERT statements (schema-bookkeeping vs application-data)
  - Application tables that would be seeded
  - The migration-ledger INSERTs (permitted bookkeeping)

Classifies each migration into:
  - SCHEMA_ONLY: no application-data INSERTs
  - SCHEMA + BOOKKEEPING: only migration-ledger INSERTs
  - CONTAINS_SEED: has application-data INSERTs (PROHIBITED for fresh install)
"""
import os, re, json

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'

# Application tables that should NEVER be seeded in a fresh install
APP_TABLES_RE = re.compile(
    r'INSERT\s+INTO\s+(?:public\.)?(\w+)\s', re.IGNORECASE)

def audit_file(path):
    """Return (inserts_total, ledger_inserts, app_inserts, app_tables_seeded, app_insert_details)."""
    with open(path) as f:
        content = f.read()
    # Strip line comments and block comments to avoid false matches
    # (but keep statement structure)
    lines = content.split('\n')
    inserts_total = 0
    ledger_inserts = 0
    app_inserts = 0
    app_tables = set()
    app_details = []
    for i, line in enumerate(lines, 1):
        stripped = line.strip()
        # Match INSERT INTO at start of statement (after optional whitespace)
        m = re.match(r'INSERT\s+INTO\s+(?:public\.)?(\w+)', stripped, re.IGNORECASE)
        if m:
            table = m.group(1).lower()
            inserts_total += 1
            if table == 'schema_migrations' or 'supabase_migrations' in stripped.lower():
                ledger_inserts += 1
            else:
                app_inserts += 1
                app_tables.add(table)
                # Capture a short snippet of the insert
                snippet = stripped[:100]
                app_details.append({'line': i, 'table': table, 'snippet': snippet})
    return inserts_total, ledger_inserts, app_inserts, sorted(app_tables), app_details

# Get all forward migrations (exclude rollback files), sorted
all_files = []
for f in sorted(os.listdir(MIGRATIONS_DIR)):
    if not f.endswith('.sql'):
        continue
    if 'rollback' in f.lower():
        continue
    all_files.append(f)

print(f"=== §5 Migration seed-statement audit ({len(all_files)} files) ===\n")

results = []
seed_migrations = []
for fname in all_files:
    path = os.path.join(MIGRATIONS_DIR, fname)
    total, ledger, app, tables, details = audit_file(path)
    classification = 'SCHEMA_ONLY'
    if app > 0:
        classification = 'CONTAINS_SEED'
        seed_migrations.append(fname)
    elif ledger > 0:
        classification = 'SCHEMA + BOOKKEEPING'
    results.append({
        'file': fname,
        'inserts_total': total,
        'ledger_inserts': ledger,
        'app_inserts': app,
        'app_tables_seeded': tables,
        'classification': classification,
    })

# Print summary table
print(f"{'File':<52} {'Ins':>4} {'Ledg':>4} {'App':>4}  Classification")
print("-" * 100)
for r in results:
    flag = ' *** SEED' if r['classification'] == 'CONTAINS_SEED' else ''
    print(f"{r['file']:<52} {r['inserts_total']:>4} {r['ledger_inserts']:>4} {r['app_inserts']:>4}  {r['classification']}{flag}")
    if r['app_tables_seeded']:
        print(f"  {'':52} seeded tables: {', '.join(r['app_tables_seeded'])}")

print(f"\n=== Summary ===")
print(f"Total forward migrations: {len(all_files)}")
print(f"SCHEMA_ONLY:              {sum(1 for r in results if r['classification']=='SCHEMA_ONLY')}")
print(f"SCHEMA + BOOKKEEPING:     {sum(1 for r in results if r['classification']=='SCHEMA + BOOKKEEPING')}")
print(f"CONTAINS_SEED:            {sum(1 for r in results if r['classification']=='CONTAINS_SEED')}")
print(f"\nSeed-containing migrations ({len(seed_migrations)}):")
for s in seed_migrations:
    r = next(x for x in results if x['file'] == s)
    print(f"  {s}: seeds {', '.join(r['app_tables_seeded'])} ({r['app_inserts']} INSERTs)")

os.makedirs(EVIDENCE, exist_ok=True)
with open(f'{EVIDENCE}/seed_audit.json', 'w') as f:
    json.dump({'results': results, 'seed_migrations': seed_migrations}, f, indent=2)
print(f"\nEvidence: {EVIDENCE}/seed_audit.json")
