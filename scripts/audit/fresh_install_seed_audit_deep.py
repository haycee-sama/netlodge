#!/usr/bin/env python3
"""Phase 9 Fresh Install — §5 deep seed audit.

For each seed-containing migration, extract the EXACT INSERT statements
(with line numbers and full context) so we can:
  1. Determine if the INSERT is standalone (easy to strip) or inside a DO block
     (requires care — the DO block may also contain schema logic).
  2. Classify the seeded data:
     - CATALOGUE: roles, permissions, role_permissions, financial_accounts,
       retention_policies, notification_templates, platform_config_definitions.
       These are reference data that the schema may depend on (e.g. RLS policies
       that check has_permission('some.code')). The directive forbids seeding
       them in a fresh install, so we strip them; the schema will still install
       but functions that assume catalogue entries will return empty results.
     - TEST_DATA: bookings, payments, ledger entries, profiles, properties,
       audit_logs, etc. These are clearly application records that must NEVER
       be seeded in a fresh install.
  3. Build a per-migration strip plan: which line ranges to remove.
"""
import os, re, json

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'

# Catalogue/reference tables: seeded data that defines the app's vocabulary
# but is NOT application transactional data. Per directive §2, these are
# PROHIBITED in a fresh install ("Populating role catalogues", "Populating
# permission catalogues", "Populating lookup tables with application records").
CATALOGUE_TABLES = {
    'roles', 'permissions', 'role_permissions',
    'financial_accounts',  # chart of accounts
    'retention_policies',  # retention framework catalogue
    'notification_templates',
    'platform_config_definitions', 'platform_config_versions',
}

# Test/application data tables: actual transactional records
TEST_DATA_TABLES = {
    'profiles', 'user_roles', 'audit_logs', 'security_events',
    'properties', 'property_ownerships', 'property_ownership_transfers',
    'bookings', 'booking_items', 'booking_cost_breakdowns', 'booking_idempotency_keys',
    'booking_status_history', 'booking_cancellations', 'booking_checkins', 'booking_checkouts',
    'booking_financial_allocations',
    'payment_attempts', 'refund_requests',
    'financial_ledger_entries', 'payout_requests', 'referral_attribution_snapshots',
    'verification_cases', 'verification_decisions',
    'conversations', 'messages', 'conversation_read_state',
    'reviews', 'review_responses', 'review_reports',
    'support_tickets', 'ticket_messages', 'ticket_assignments', 'ticket_attachments',
    'ticket_status_history',
    'risk_flags', 'risk_notes', 'risk_status_history',
    'notification_outbox',
    'admin_invitations',
    'retention_runs',  # execution records (not catalogue)
}

def classify_table(table):
    if table in CATALOGUE_TABLES:
        return 'CATALOGUE'
    if table in TEST_DATA_TABLES:
        return 'TEST_DATA'
    return 'UNKNOWN'

def audit_migration(path):
    """Return list of INSERT occurrences with line, table, classification,
    and whether inside a DO block."""
    with open(path) as f:
        lines = f.readlines()
    in_do_block = False
    inserts = []
    for i, line in enumerate(lines, 1):
        stripped = line.strip()
        if re.match(r'DO\s+\$', stripped, re.IGNORECASE):
            in_do_block = True
        if in_do_block and re.match(r'END\s+\$', stripped, re.IGNORECASE):
            # The END $$ line is still part of the DO block
            pass
        m = re.match(r'INSERT\s+INTO\s+(?:public\.)?(\w+)', stripped, re.IGNORECASE)
        if m:
            table = m.group(1).lower()
            if table == 'schema_migrations':
                inserts.append({'line': i, 'table': table, 'class': 'BOOKKEEPING',
                                'in_do_block': in_do_block})
            else:
                inserts.append({'line': i, 'table': table, 'class': classify_table(table),
                                'in_do_block': in_do_block})
        # Reset DO block tracking after END $$;
        if in_do_block and re.match(r'END\s+\$\$\s*;', stripped, re.IGNORECASE):
            in_do_block = False
    return inserts

# Only audit the 55 seed-containing migrations
with open(f'{EVIDENCE}/seed_audit.json') as f:
    audit = json.load(f)
seed_files = [r['file'] for r in audit['results'] if r['classification'] == 'CONTAINS_SEED']

print(f"=== Deep seed audit of {len(seed_files)} seed-containing migrations ===\n")
deep_results = {}
for fname in seed_files:
    path = os.path.join(MIGRATIONS_DIR, fname)
    inserts = audit_migration(path)
    deep_results[fname] = inserts
    cats = {}
    for ins in inserts:
        cats[ins['class']] = cats.get(ins['class'], 0) + 1
    do_block = sum(1 for i in inserts if i['in_do_block'])
    standalone = len(inserts) - do_block
    print(f"  {fname}")
    print(f"    {len(inserts)} INSERTs ({standalone} standalone, {do_block} in DO block)")
    print(f"    classification: {cats}")
    # Show first 3 with details
    for ins in inserts[:3]:
        print(f"      L{ins['line']:>4} {ins['class']:<10} {'(DO)' if ins['in_do_block'] else '     '} {ins['table']}")

with open(f'{EVIDENCE}/seed_audit_deep.json', 'w') as f:
    json.dump(deep_results, f, indent=2)
print(f"\nEvidence: {EVIDENCE}/seed_audit_deep.json")
