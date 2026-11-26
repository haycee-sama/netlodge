#!/usr/bin/env python3
"""Phase 9 Fresh Install — §5 PRECISE seed audit (v2).

Correctly distinguishes:
  1. SEED INSERTs — top-level standalone INSERTs that populate application
     tables with fixed data. PROHIBITED in fresh install.
  2. FUNCTION-BODY INSERTs — INSERTs inside CREATE FUNCTION ... AS $$ ... $$.
     These are function logic, NOT seed data. PERMITTED.
  3. BOOKKEEPING INSERTs — into supabase_migrations.schema_migrations. PERMITTED.

Approach: parse the SQL file line by line, tracking whether we are inside a
dollar-quoted string (function body). Only top-level INSERTs (outside any
$$ ... $$ block) that target application tables are classified as SEED.
"""
import os, re, json

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'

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
    'retention_runs',
}

def classify_table(table):
    if table in CATALOGUE_TABLES: return 'CATALOGUE'
    if table in TEST_DATA_TABLES: return 'TEST_DATA'
    return 'UNKNOWN'

def audit_migration_precise(path):
    """Track dollar-quote nesting. A line is 'top-level' only if the dollar-quote
    depth is 0 at the START of the INSERT statement."""
    with open(path) as f:
        lines = f.readlines()
    # We need to track dollar-quote state. Tags can be $$ or $function$ or $body$ etc.
    # A dollar-quote starts with $tag$ and ends with the same $tag$.
    # Build a simple scanner.
    depth = 0
    tag_stack = []
    inserts = []
    for i, line in enumerate(lines, 1):
        # Scan the line for dollar-quote tags
        pos = 0
        line_depth_at_start = depth
        while pos < len(line):
            # Look for a dollar-quote tag: $<identifier>$
            m = re.search(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', line[pos:])
            if not m:
                break
            tag = m.group(0)  # e.g. $$ or $function$
            abs_pos = pos + m.start()
            if depth > 0 and tag == tag_stack[-1]:
                # Closing tag
                tag_stack.pop()
                depth -= 1
            else:
                # Opening tag
                tag_stack.append(tag)
                depth += 1
            pos = abs_pos + len(tag)
        # Check if this line starts an INSERT (top-level only if depth==0 at line start
        # AND we weren't inside a function body at the start of the line)
        stripped = line.strip()
        if line_depth_at_start == 0:
            m2 = re.match(r'INSERT\s+INTO\s+(?:public\.)?(\w+)', stripped, re.IGNORECASE)
            if m2:
                table = m2.group(1).lower()
                if table == 'schema_migrations':
                    inserts.append({'line': i, 'table': table, 'class': 'BOOKKEEPING'})
                else:
                    inserts.append({'line': i, 'table': table, 'class': classify_table(table)})
    return inserts

# Audit all forward migrations
all_files = sorted(f for f in os.listdir(MIGRATIONS_DIR)
                   if f.endswith('.sql') and 'rollback' not in f.lower())

print(f"=== PRECISE seed audit (v2) of {len(all_files)} migrations ===\n")
results = []
seed_migrations = []
for fname in all_files:
    path = os.path.join(MIGRATIONS_DIR, fname)
    inserts = audit_migration_precise(path)
    seed_inserts = [i for i in inserts if i['class'] in ('CATALOGUE', 'TEST_DATA', 'UNKNOWN')]
    bookkeeping = [i for i in inserts if i['class'] == 'BOOKKEEPING']
    if seed_inserts:
        seed_migrations.append(fname)
    results.append({
        'file': fname,
        'seed_inserts': seed_inserts,
        'bookkeeping_inserts': bookkeeping,
        'has_seed': bool(seed_inserts),
    })

# Print only seed-containing migrations
print(f"Seed-containing migrations (top-level INSERTs only): {len(seed_migrations)}\n")
for r in results:
    if not r['has_seed']:
        continue
    print(f"  {r['file']}")
    for ins in r['seed_inserts']:
        print(f"    L{ins['line']:>4} [{ins['class']:<10}] {ins['table']}")

# Summary
total_seed = sum(len(r['seed_inserts']) for r in results)
total_bookkeeping = sum(len(r['bookkeeping_inserts']) for r in results)
print(f"\n=== Summary ===")
print(f"Total migrations: {len(all_files)}")
print(f"Migrations with top-level seed INSERTs: {len(seed_migrations)}")
print(f"Total seed INSERTs (to strip): {total_seed}")
print(f"Total bookkeeping INSERTs (permitted): {total_bookkeeping}")
print(f"Migrations with ONLY bookkeeping (no seed): {sum(1 for r in results if not r['has_seed'] and r['bookkeeping_inserts'])}")

with open(f'{EVIDENCE}/seed_audit_precise.json', 'w') as f:
    json.dump({'results': results, 'seed_migrations': seed_migrations,
               'total_seed_inserts': total_seed}, f, indent=2)
print(f"\nEvidence: {EVIDENCE}/seed_audit_precise.json")
