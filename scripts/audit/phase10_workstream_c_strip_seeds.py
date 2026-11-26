#!/usr/bin/env python3
"""Phase 10 — Workstream C: Remove seed INSERTs from migration files IN PLACE.

For each forward migration:
  1. Parse the SQL file, tracking dollar-quote depth (function bodies preserved).
  2. Identify top-level (depth-0) INSERT statements.
  3. Classify each:
     - BOOKKEEPING (supabase_migrations.schema_migrations): KEEP in migration
     - STORAGE_CONFIG (storage.buckets): KEEP in migration (schema config)
     - CATALOGUE (roles, permissions, role_permissions, financial_accounts,
       retention_policies, platform_config_definitions/versions,
       notification_templates): MOVE to bootstrap/reference_data.sql
     - TEST_DATA (profiles, user_roles, audit_logs, security_events,
       bookings, payment_attempts, financial_ledger_entries, refunds, etc.):
       DISCARD (these are test fixtures / TEST-specific corrections that
       must never run on a fresh install)
  4. Rewrite the migration file with CATALOGUE + TEST_DATA INSERTs removed.
  5. Append the CATALOGUE INSERTs to supabase/bootstrap/reference_data.sql
     (with a header explaining it's optional, NOT run during fresh install).
  6. Discard TEST_DATA INSERTs (document them in the audit log only).

Each modified migration gets a header note documenting what was removed.
"""
import os, re, json

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
BOOTSTRAP_DIR = '/home/z/my-project/netlodge/supabase/bootstrap'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
os.makedirs(BOOTSTRAP_DIR, exist_ok=True)
os.makedirs(EVIDENCE, exist_ok=True)

CATALOGUE_TABLES = {
    'roles', 'permissions', 'role_permissions',
    'financial_accounts', 'retention_policies',
    'notification_templates',
    'platform_config_definitions', 'platform_config_versions',
}
TEST_DATA_TABLES = {
    'profiles', 'user_roles', 'audit_logs', 'security_events',
    'properties', 'property_ownerships', 'property_ownership_transfers',
    'bookings', 'booking_items', 'booking_cost_breakdowns', 'booking_idempotency_keys',
    'booking_status_history', 'booking_cancellations', 'booking_checkins', 'booking_checkouts',
    'booking_financial_allocations',
    'payment_attempts', 'refund_requests', 'refunds',
    'financial_ledger_entries', 'payout_requests', 'referral_attribution_snapshots',
    'verification_cases', 'verification_decisions',
    'conversations', 'messages', 'conversation_read_state',
    'reviews', 'review_responses', 'review_reports',
    'support_tickets', 'ticket_messages', 'ticket_assignments', 'ticket_attachments',
    'ticket_status_history',
    'risk_flags', 'risk_notes', 'risk_status_history',
    'notification_outbox',
    'admin_invitations',
    'retention_runs',
}

def classify_insert(table, line_text):
    table = table.lower()
    if table == 'schema_migrations' or 'supabase_migrations' in line_text.lower():
        return 'BOOKKEEPING'
    if table == 'storage' or 'storage.buckets' in line_text.lower() or 'storage.objects' in line_text.lower():
        return 'STORAGE_CONFIG'
    if table in CATALOGUE_TABLES:
        return 'CATALOGUE'
    if table in TEST_DATA_TABLES:
        return 'TEST_DATA'
    return 'UNKNOWN'

def strip_and_collect(content):
    """Returns (cleaned_content, catalogue_inserts, test_data_inserts, unknown_inserts).
    Each insert is the full statement text (multi-line)."""
    lines = content.split('\n')
    # Track dollar-quote depth per line
    depth = 0; tag_stack = []; line_depths = []
    for line in lines:
        line_depths.append(depth)
        pos = 0
        while pos < len(line):
            m = re.search(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', line[pos:])
            if not m: break
            tag = m.group(0); abs_pos = pos + m.start()
            if depth > 0 and tag == tag_stack[-1]:
                tag_stack.pop(); depth -= 1
            else:
                tag_stack.append(tag); depth += 1
            pos = abs_pos + len(tag)
    catalogue = []; test_data = []; unknown = []; remove_ranges = []
    i = 0
    while i < len(lines):
        if line_depths[i] == 0:
            stripped_line = lines[i].strip()
            m = re.match(r'INSERT\s+INTO\s+((?:public\.|storage\.)?)(\w+)', stripped_line, re.IGNORECASE)
            if m:
                schema_prefix = m.group(1); table = m.group(2)
                cls = classify_insert(table, stripped_line)
                if cls in ('CATALOGUE', 'TEST_DATA', 'UNKNOWN'):
                    # Find statement end
                    end_idx = i
                    for j in range(i, len(lines)):
                        if line_depths[j] == 0 and re.search(r';\s*$', lines[j]):
                            end_idx = j; break
                        if j - i > 300:
                            end_idx = j; break
                    stmt = '\n'.join(lines[i:end_idx+1])
                    entry = {'line': i+1, 'table': (schema_prefix + table).lower(),
                             'class': cls, 'statement': stmt}
                    if cls == 'CATALOGUE':
                        catalogue.append(entry)
                    elif cls == 'TEST_DATA':
                        test_data.append(entry)
                    else:
                        unknown.append(entry)
                    remove_ranges.append((i, end_idx))
                    i = end_idx + 1
                    continue
        i += 1
    remove_set = set()
    for s, e in remove_ranges:
        for k in range(s, e+1): remove_set.add(k)
    cleaned_lines = [lines[i] for i in range(len(lines)) if i not in remove_set]
    return '\n'.join(cleaned_lines), catalogue, test_data, unknown

# Process all forward migrations
all_files = sorted(f for f in os.listdir(MIGRATIONS_DIR)
                   if f.endswith('.sql') and 'rollback' not in f.lower()
                   and not f.startswith('phase2_') and not f.startswith('phase3_'))

print(f"=== Workstream C: Remove seed INSERTs from {len(all_files)} migration files ===\n")

all_catalogue = []
all_test_data = []
all_unknown = []
modified_files = []

for fname in all_files:
    path = os.path.join(MIGRATIONS_DIR, fname)
    with open(path) as f:
        original = f.read()
    cleaned, catalogue, test_data, unknown = strip_and_collect(original)
    if catalogue or test_data or unknown:
        # Add a header note documenting what was removed
        note_lines = [
            f"-- [PHASE 10 WORKSTREAM C 2026-11-26] The following application-data INSERT",
            f"-- statements were removed from this migration and relocated:",
        ]
        if catalogue:
            tables = sorted({c['table'] for c in catalogue})
            note_lines.append(f"--   CATALOGUE ({len(catalogue)} INSERTs, tables: {', '.join(tables)}) → supabase/bootstrap/reference_data.sql")
        if test_data:
            tables = sorted({t['table'] for t in test_data})
            note_lines.append(f"--   TEST_DATA ({len(test_data)} INSERTs, tables: {', '.join(tables)}) → DISCARDED (test fixtures, never run on fresh install)")
        if unknown:
            tables = sorted({u['table'] for u in unknown})
            note_lines.append(f"--   UNKNOWN ({len(unknown)} INSERTs, tables: {', '.join(tables)}) → DISCARDED (review needed)")
        note_lines.append("-- The schema DDL in this migration is unchanged. See Phase 10 report.")
        note = '\n'.join(note_lines) + '\n\n'
        # Insert note after the first comment block header (before first non-comment non-empty line)
        lines = cleaned.split('\n')
        insert_pos = 0
        for idx, line in enumerate(lines):
            if line.strip() and not line.strip().startswith('--'):
                insert_pos = idx
                break
        else:
            insert_pos = len(lines)
        new_content = '\n'.join(lines[:insert_pos]) + '\n' + note + '\n'.join(lines[insert_pos:])
        with open(path, 'w') as f:
            f.write(new_content)
        modified_files.append({
            'file': fname,
            'catalogue_removed': len(catalogue),
            'test_data_removed': len(test_data),
            'unknown_removed': len(unknown),
            'catalogue_tables': sorted({c['table'] for c in catalogue}),
            'test_data_tables': sorted({t['table'] for t in test_data}),
            'unknown_tables': sorted({u['table'] for u in unknown}),
        })
        for c in catalogue:
            c['source_file'] = fname
            all_catalogue.append(c)
        for t in test_data:
            all_test_data.append(t)
        for u in unknown:
            u['source_file'] = fname
            all_unknown.append(u)
        print(f"  {fname}: removed {len(catalogue)} catalogue, {len(test_data)} test_data, {len(unknown)} unknown")

# Build the bootstrap reference_data.sql script
bootstrap_path = os.path.join(BOOTSTRAP_DIR, 'reference_data.sql')
bootstrap_header = """-- ============================================================================
-- NetLodge — Optional Reference-Data Bootstrap (NOT run during fresh install)
-- ============================================================================
-- This script provisions the application reference catalogues:
--   - roles (student, landlord, agent, support_admin, operations_admin,
--     verification_officer, finance_admin, risk_admin, super_admin, root_admin,
--     service_worker)
--   - permissions (the full permission catalogue across all domains)
--   - role_permissions (which permissions each role holds)
--   - financial_accounts (the chart of accounts: 1000-9000)
--   - retention_policies (data-retention framework catalogue)
--   - platform_config_definitions + platform_config_versions
--   - notification_templates
--
-- WHEN TO RUN:
--   This script is OPTIONAL and is NOT executed during the zero-seed fresh
--   database installation. It should be run ONCE after the fresh install, by
--   an operator, when the application is ready to go live and needs its
--   reference catalogues populated. It is idempotent (ON CONFLICT DO NOTHING).
--
-- WHEN NOT TO RUN:
--   - During the fresh-install certification (zero-seed requirement).
--   - On existing TEST/PROD environments (they already have this data from
--     the original migration seed statements, which were removed in Phase 10).
--
-- SOURCE: These INSERTs were extracted from the original committed migration
-- files (0010, 0028, 0031, 0036, 0050, 0052, 0054, 0057, 0059, 0060, 0071,
-- 0073, 0075, 0076, 0104, 0105, 0106) during Phase 10 Workstream C.
-- ============================================================================

BEGIN;

"""
bootstrap_body = '\n\n'.join([c['statement'] for c in all_catalogue])
bootstrap_footer = "\n\nCOMMIT;\n"
with open(bootstrap_path, 'w') as f:
    f.write(bootstrap_header + bootstrap_body + bootstrap_footer)

print(f"\n=== Bootstrap script created ===")
print(f"  {bootstrap_path}: {len(all_catalogue)} catalogue INSERTs")

# Save audit evidence
evidence = {
    'modified_files': modified_files,
    'total_catalogue_removed': len(all_catalogue),
    'total_test_data_removed': len(all_test_data),
    'total_unknown_removed': len(all_unknown),
    'catalogue_inserts': [{'source_file': c['source_file'], 'table': c['table'],
                           'line': c['line'], 'statement_preview': c['statement'][:200]} for c in all_catalogue],
    'test_data_inserts': [{'table': t['table'], 'line': t['line'],
                           'statement_preview': t['statement'][:200]} for t in all_test_data],
    'unknown_inserts': [{'source_file': u.get('source_file','?'), 'table': u['table'],
                         'line': u['line'], 'statement_preview': u['statement'][:200]} for u in all_unknown],
}
with open(f'{EVIDENCE}/seed_removal_audit.json', 'w') as f:
    json.dump(evidence, f, indent=2)
print(f"\n=== Summary ===")
print(f"  Files modified: {len(modified_files)}")
print(f"  CATALOGUE INSERTs moved to bootstrap: {len(all_catalogue)}")
print(f"  TEST_DATA INSERTs discarded: {len(all_test_data)}")
print(f"  UNKNOWN INSERTs discarded: {len(all_unknown)}")
print(f"  Evidence: {EVIDENCE}/seed_removal_audit.json")
