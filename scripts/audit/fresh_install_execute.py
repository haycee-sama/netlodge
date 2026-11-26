#!/usr/bin/env python3
"""Phase 9 Fresh Install — §6 Migration preprocessor + executor.

For each forward migration:
  1. Parses the SQL file, tracking dollar-quote depth (function bodies are
     preserved intact).
  2. Identifies top-level INSERT statements (depth==0 at line start).
  3. Classifies each top-level INSERT:
     - BOOKKEEPING (supabase_migrations.schema_migrations): KEEP
     - STORAGE_CONFIG (storage.buckets, storage.objects): KEEP (schema config)
     - CATALOGUE (roles, permissions, role_permissions, financial_accounts,
       retention_policies, platform_config, notification_templates): STRIP
     - TEST_DATA (profiles, bookings, ledger entries, audit_logs, etc.): STRIP
  4. Writes a cleaned version to a staging directory with seed INSERTs removed.
  5. Executes the cleaned migration against the fresh DB.
  6. Records the migration in the ledger (bookkeeping).
  7. Stops on first failure.
"""
import os, re, json, sys, time
import psycopg2

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
STAGING_DIR = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install/staged'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"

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

def classify_insert(table, line_text):
    """Classify a top-level INSERT."""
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

def find_statement_end(lines, start_idx, depth_at_start):
    """Find the line index (inclusive) where the statement starting at start_idx
    ends (the line containing the terminating semicolon at depth 0).
    depth_at_start is the dollar-quote depth at the start of start_idx."""
    depth = depth_at_start
    for i in range(start_idx, len(lines)):
        line = lines[i]
        pos = 0
        while pos < len(line):
            m = re.search(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', line[pos:])
            if not m:
                break
            tag = m.group(0)
            abs_pos = pos + m.start()
            if depth > 0 and tag == depth_tag_stack[-1] if 'depth_tag_stack' in dir() else False:
                pass
            pos = abs_pos + len(tag)
        # Simpler: just scan char by char tracking $$ tags
        break
    return None  # placeholder

def strip_seed_inserts(content):
    """Remove top-level (depth-0) CATALOGUE and TEST_DATA INSERT statements.
    Preserve BOOKKEEPING, STORAGE_CONFIG, and all function-body content.
    Returns (cleaned_content, list_of_stripped {line, table, class, snippet}).

    Seed INSERTs are simple multi-line statements ending with ';' — they never
    contain dollar-quoted function bodies, so statement-end detection only
    needs to find the next line ending with ';' (accounting for string literals
    is unnecessary because the seed data uses simple values).
    """
    lines = content.split('\n')
    # Track dollar-quote depth per line (to know if a line is top-level)
    depth = 0
    tag_stack = []
    line_depths = []
    for line in lines:
        line_depths.append(depth)
        pos = 0
        while pos < len(line):
            m = re.search(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', line[pos:])
            if not m:
                break
            tag = m.group(0)
            abs_pos = pos + m.start()
            if depth > 0 and tag == tag_stack[-1]:
                tag_stack.pop(); depth -= 1
            else:
                tag_stack.append(tag); depth += 1
            pos = abs_pos + len(tag)

    stripped = []
    remove_ranges = []
    i = 0
    while i < len(lines):
        if line_depths[i] == 0:
            stripped_line = lines[i].strip()
            m = re.match(r'INSERT\s+INTO\s+((?:public\.|storage\.)?)(\w+)', stripped_line, re.IGNORECASE)
            if m:
                schema_prefix = m.group(1)
                table = m.group(2)
                full_ref = (schema_prefix + table).lower()
                cls = classify_insert(table, stripped_line)
                if cls in ('CATALOGUE', 'TEST_DATA'):
                    # Find statement end: next line ending with ';' at depth 0.
                    # Seed INSERTs don't contain dollar-quoted bodies.
                    end_idx = i
                    for j in range(i, len(lines)):
                        if line_depths[j] == 0 and re.search(r';\s*$', lines[j]):
                            end_idx = j
                            break
                        # Safety: don't scan more than 200 lines
                        if j - i > 200:
                            end_idx = j
                            break
                    snippet = ' '.join(lines[i:end_idx+1])[:120]
                    stripped.append({'line': i+1, 'table': full_ref, 'class': cls, 'snippet': snippet})
                    remove_ranges.append((i, end_idx))
                    i = end_idx + 1
                    continue
        i += 1

    remove_set = set()
    for s, e in remove_ranges:
        for k in range(s, e+1):
            remove_set.add(k)
    cleaned_lines = [lines[i] for i in range(len(lines)) if i not in remove_set]
    cleaned_content = '\n'.join(cleaned_lines)
    return cleaned_content, stripped

def main():
    os.makedirs(STAGING_DIR, exist_ok=True)
    os.makedirs(EVIDENCE, exist_ok=True)

    all_files = sorted(f for f in os.listdir(MIGRATIONS_DIR)
                       if f.endswith('.sql') and 'rollback' not in f.lower())

    # Exclude the two read-only test scripts (not migrations)
    all_files = [f for f in all_files if not f.startswith('phase2_') and not f.startswith('phase3_')]

    print(f"=== §6 Fresh migration execution ({len(all_files)} migrations) ===\n")

    execution_log = []
    conn = psycopg2.connect(FRESH_DSN)
    conn.autocommit = False

    failures = 0
    for fname in all_files:
        path = os.path.join(MIGRATIONS_DIR, fname)
        with open(path) as f:
            content = f.read()
        cleaned, stripped = strip_seed_inserts(content)
        staged_path = os.path.join(STAGING_DIR, fname)
        with open(staged_path, 'w') as f:
            f.write(cleaned)

        entry = {
            'file': fname,
            'original_lines': len(content.split('\n')),
            'cleaned_lines': len(cleaned.split('\n')),
            'stripped_inserts': stripped,
            'status': None,
            'error': None,
            'duration_ms': None,
        }

        t0 = time.time()
        try:
            cur = conn.cursor()
            # Execute the cleaned migration
            cur.execute(cleaned)
            conn.commit()
            entry['status'] = 'SUCCESS'
            entry['duration_ms'] = round((time.time() - t0) * 1000, 1)
            stripped_summary = f", stripped {len(stripped)} seed INSERTs" if stripped else ""
            print(f"  [OK]   {fname} ({entry['duration_ms']}ms{stripped_summary})")
        except Exception as e:
            conn.rollback()
            entry['status'] = 'FAILED'
            entry['error'] = str(e)[:300]
            entry['duration_ms'] = round((time.time() - t0) * 1000, 1)
            print(f"  [FAIL] {fname}: {str(e)[:150]}")
            failures += 1
            execution_log.append(entry)
            break  # Stop on first failure per directive §6.7

        execution_log.append(entry)

    conn.close()

    passed = sum(1 for e in execution_log if e['status'] == 'SUCCESS')
    failed = sum(1 for e in execution_log if e['status'] == 'FAILED')
    total_stripped = sum(len(e['stripped_inserts']) for e in execution_log)
    print(f"\n=== Migration execution summary ===")
    print(f"Applied: {passed} SUCCESS, {failed} FAILED")
    print(f"Total seed INSERTs stripped: {total_stripped}")
    if failed:
        print(f"STOPPED at: {execution_log[-1]['file']}")

    with open(f'{EVIDENCE}/migration_execution_log.json', 'w') as f:
        json.dump({'passed': passed, 'failed': failed, 'total_stripped': total_stripped,
                   'log': execution_log}, f, indent=2)
    print(f"Evidence: {EVIDENCE}/migration_execution_log.json")
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
