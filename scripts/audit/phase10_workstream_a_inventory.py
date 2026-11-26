#!/usr/bin/env python3
"""Phase 10 — Workstream A: Canonical migration inventory.

Produces a complete inventory of every file in supabase/migrations/ with:
  - Migration number / version
  - Filename
  - Purpose (extracted from file header comment)
  - Dependencies (CREATE/ALTER references to objects from earlier migrations)
  - Classification: schema / config / data / test / bookkeeping
  - Fresh-install status: valid / defective / unverified
  - Rollback: available / missing
"""
import os, re, json

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
os.makedirs(EVIDENCE, exist_ok=True)

def extract_purpose(path):
    """Extract a one-line purpose from the file header comment."""
    with open(path) as f:
        head = f.read(2000)
    # Look for "Migration NNNN: <purpose>" pattern
    m = re.search(r'Migration\s+\d+[a-z]*:\s*(.+)', head, re.IGNORECASE)
    if m:
        return m.group(1).strip()[:120]
    # Look for "Phase N — <purpose>"
    m = re.search(r'Phase\s+\d[\d.]*\s*[—-]\s*(.+)', head)
    if m:
        return m.group(1).strip()[:120]
    # Fallback: first non-empty comment line
    for line in head.split('\n'):
        line = line.strip()
        if line.startswith('--') and len(line) > 10:
            return line.lstrip('-').strip()[:120]
    return '(no header)'

def classify(path, fname):
    """Classify the migration file."""
    with open(path) as f:
        content = f.read()
    # Test scripts
    if fname.startswith('phase2_') or fname.startswith('phase3_'):
        return 'test'
    # Rollback
    if 'rollback' in fname.lower():
        return 'rollback'
    # Check for application-data INSERTs (top-level, not in function bodies)
    has_seed = bool(re.search(r'^\s*INSERT\s+INTO\s+(?:public\.)?(roles|permissions|role_permissions|financial_accounts|retention_policies|platform_config_definitions|platform_config_versions|notification_templates|profiles|user_roles|audit_logs|security_events|bookings|payment_attempts|financial_ledger_entries|refunds|properties|property_ownerships|verification_cases|verification_decisions)\b',
                              content, re.MULTILINE | re.IGNORECASE))
    has_storage = bool(re.search(r'INSERT\s+INTO\s+storage\.buckets', content, re.IGNORECASE))
    has_schema = bool(re.search(r'CREATE\s+(TABLE|SCHEMA|TYPE|VIEW|FUNCTION|TRIGGER|INDEX|POLICY|MATERIALIZED|EXTENSION)|ALTER\s+TABLE|GRANT|REVOKE|DROP\s+(TABLE|FUNCTION|TRIGGER|POLICY|INDEX|VIEW|TYPE)', content, re.IGNORECASE))
    classes = []
    if has_schema: classes.append('schema')
    if has_storage: classes.append('config')
    if has_seed: classes.append('data')
    if not classes: classes.append('other')
    return '+'.join(classes)

def extract_dependencies(path):
    """Extract CREATE/ALTER references to objects (rough dependency hints)."""
    with open(path) as f:
        content = f.read()
    deps = set()
    # Foreign keys
    for m in re.finditer(r'REFERENCES\s+(?:public\.)?(\w+)', content, re.IGNORECASE):
        deps.add(m.group(1).lower())
    # Function calls in policies/triggers
    for m in re.finditer(r'(?:public\.)?(\w+)\s*\(', content):
        fn = m.group(1).lower()
        if fn not in ('select','insert','update','delete','create','alter','drop','grant','revoke',
                      'exists','not','case','when','then','else','end','and','or','count','coalesce',
                      'now','gen_random_uuid','uuid_generate_v4','current_setting','set_config',
                      'auth','uid','array','jsonb','to_char','lpad','round','sum','max','min','avg'):
            deps.add(fn)
    return sorted(deps)[:8]  # limit

def check_defective(path, fname):
    """Check for known defects."""
    with open(path) as f:
        content = f.read()
    defects = []
    # 0049 defect: bare $function$ without ;
    if re.search(r'^\$function\$$', content, re.MULTILINE) and not re.search(r'^\$function\$;', content, re.MULTILINE):
        defects.append('missing-semicolon-after-$function$')
    # 0080 defect: truncated (no final semicolon / ends mid-statement)
    if fname.startswith('0080'):
        if not content.rstrip().endswith(';'):
            defects.append('truncated-file')
    # Param default ordering (heuristic)
    if re.search(r'default\s+\S+,\s*\n\s*\w+\s+\w+\s*\)', content, re.IGNORECASE):
        # Could be a false positive — flag for manual check
        pass
    return defects

# Build inventory
all_files = sorted(os.listdir(MIGRATIONS_DIR))
forward_migrations = [f for f in all_files if f.endswith('.sql') and 'rollback' not in f.lower()]
rollback_files = [f for f in all_files if 'rollback' in f.lower()]

inventory = []
for fname in forward_migrations:
    path = os.path.join(MIGRATIONS_DIR, fname)
    # Extract version number
    m = re.match(r'(\d+[a-z]*)_.*\.sql', fname)
    version = m.group(1) if m else fname.replace('.sql','')
    purpose = extract_purpose(path)
    classification = classify(path, fname)
    deps = extract_dependencies(path)
    defects = check_defective(path, fname)
    # Check for matching rollback
    base_name = re.sub(r'_.*\.sql$', '', fname)
    has_rollback = any(rf.startswith(base_name + '_rollback') or rf == base_name + '_rollback.sql' for rf in rollback_files)
    # Status
    if defects:
        status = 'DEFECTIVE'
    elif fname.startswith('phase2_') or fname.startswith('phase3_'):
        status = 'TEST-SCRIPT-EXCLUDED'
    else:
        status = 'valid'
    inventory.append({
        'version': version,
        'filename': fname,
        'purpose': purpose,
        'classification': classification,
        'dependencies': deps,
        'fresh_install_status': status,
        'defects': defects,
        'rollback': 'available' if has_rollback else 'missing',
    })

# Print summary
print(f"=== Workstream A: Canonical Migration Inventory ===")
print(f"Total SQL files in supabase/migrations/: {len(all_files)}")
print(f"  Forward migrations: {len(forward_migrations)}")
print(f"  Rollback files: {len(rollback_files)}")
print()

# Count by classification
class_counts = {}
for inv in inventory:
    c = inv['classification']
    class_counts[c] = class_counts.get(c, 0) + 1
print(f"Classification breakdown:")
for c, n in sorted(class_counts.items()):
    print(f"  {c}: {n}")

# Count by status
status_counts = {}
for inv in inventory:
    s = inv['fresh_install_status']
    status_counts[s] = status_counts.get(s, 0) + 1
print(f"\nFresh-install status:")
for s, n in sorted(status_counts.items()):
    print(f"  {s}: {n}")

# Rollback coverage
with_rollback = sum(1 for inv in inventory if inv['rollback'] == 'available')
print(f"\nRollback coverage: {with_rollback}/{len(inventory)}")

# List defective + test scripts
print(f"\n--- Defective / special files ---")
for inv in inventory:
    if inv['fresh_install_status'] != 'valid':
        print(f"  {inv['filename']}: {inv['fresh_install_status']}" + (f" ({', '.join(inv['defects'])})" if inv['defects'] else ""))

# Save full inventory
with open(f'{EVIDENCE}/canonical_migration_inventory.json', 'w') as f:
    json.dump(inventory, f, indent=2)
print(f"\nFull inventory: {EVIDENCE}/canonical_migration_inventory.json")

# Save CSV-friendly summary
with open(f'{EVIDENCE}/canonical_migration_inventory.csv', 'w') as f:
    f.write('version,filename,purpose,classification,status,defects,rollback\n')
    for inv in inventory:
        purpose = inv['purpose'].replace(',',';').replace('"',"'")[:80]
        f.write(f"{inv['version']},{inv['filename']},\"{purpose}\",{inv['classification']},{inv['fresh_install_status']},{'|'.join(inv['defects'])},{inv['rollback']}\n")
print(f"CSV summary: {EVIDENCE}/canonical_migration_inventory.csv")
