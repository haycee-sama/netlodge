#!/usr/bin/env python3
"""Phase 9 Fresh Install — §6 Migration executor (psql-based, v2).

Uses the pgserver-bundled psql binary to execute each staged (seed-stripped)
migration. psql correctly splits statements on ';' respecting dollar-quote
strings, so CREATE FUNCTION ... AS $function$ ... $function$ (without trailing
;) works correctly — unlike psycopg2's execute() which sends the whole string
as one statement.

Steps:
  1. Reset the fresh DB: DROP SCHEMA public CASCADE + recreate, drop other
     app schemas. (The fresh DB is disposable; this is permitted.)
  2. Re-apply all 115 staged migrations in order via psql.
  3. Stop on first failure.
"""
import os, re, json, sys, time, subprocess
import psycopg2

MIGRATIONS_DIR = '/home/z/my-project/netlodge/supabase/migrations'
STAGING_DIR = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install/staged'
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
PSQL = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql"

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

def strip_seed_inserts(content):
    lines = content.split('\n')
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
    stripped = []; remove_ranges = []; i = 0
    while i < len(lines):
        if line_depths[i] == 0:
            stripped_line = lines[i].strip()
            m = re.match(r'INSERT\s+INTO\s+((?:public\.|storage\.)?)(\w+)', stripped_line, re.IGNORECASE)
            if m:
                schema_prefix = m.group(1); table = m.group(2)
                full_ref = (schema_prefix + table).lower()
                cls = classify_insert(table, stripped_line)
                if cls in ('CATALOGUE', 'TEST_DATA'):
                    end_idx = i
                    for j in range(i, len(lines)):
                        if line_depths[j] == 0 and re.search(r';\s*$', lines[j]):
                            end_idx = j; break
                        if j - i > 200:
                            end_idx = j; break
                    snippet = ' '.join(lines[i:end_idx+1])[:120]
                    stripped.append({'line': i+1, 'table': full_ref, 'class': cls, 'snippet': snippet})
                    remove_ranges.append((i, end_idx))
                    i = end_idx + 1
                    continue
        i += 1
    remove_set = set()
    for s, e in remove_ranges:
        for k in range(s, e+1): remove_set.add(k)
    cleaned_lines = [lines[i] for i in range(len(lines)) if i not in remove_set]
    return '\n'.join(cleaned_lines), stripped

def reset_fresh_db():
    """Drop application schemas to restore empty state. The fresh DB is
    disposable — this is permitted (not TEST/PROD). Only drop schemas we own
    (public, supabase_migrations). The storage schema is platform-managed;
    we delete app bucket rows but leave the schema intact."""
    print("=== Resetting fresh DB to empty state ===")
    conn = psycopg2.connect(FRESH_DSN); conn.autocommit = True; cur = conn.cursor()
    # Drop public schema (cascades to all app objects) and recreate
    cur.execute("DROP SCHEMA IF EXISTS public CASCADE")
    cur.execute("DROP SCHEMA IF EXISTS supabase_migrations CASCADE")
    cur.execute("CREATE SCHEMA public")
    cur.execute("GRANT ALL ON SCHEMA public TO postgres, anon, authenticated, service_role")
    # Delete any app-created storage buckets (don't drop the storage schema)
    try:
        cur.execute("DELETE FROM storage.buckets WHERE id IN ('avatars','property-images','room-photos','ticket-attachments','verification-evidence','kyc-documents','verification-documents','property-documents','message-attachments','review-images')")
    except Exception:
        conn.rollback()
    # Drop all storage policies (DELETE FROM pg_policies doesn't work — it's a view)
    try:
        cur.execute("""
            DO $$
            DECLARE r record;
            BEGIN
              FOR r IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname='storage'
              LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
              END LOOP;
            END $$;
        """)
    except Exception:
        conn.rollback()
    conn.close()
    print("  Fresh DB reset complete\n")

def run_psql(staged_path):
    """Execute a staged migration via psql. Returns (success, error_snippet).
    Only treat actual ERROR lines (not NOTICEs) as failures."""
    proc = subprocess.run(
        [PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', staged_path, FRESH_DSN],
        capture_output=True, text=True, timeout=300
    )
    if proc.returncode != 0:
        # Extract actual ERROR lines (NOTICEs are not failures)
        err_lines = [l for l in proc.stderr.split('\n') if 'ERROR' in l]
        if err_lines:
            err = '; '.join(err_lines[:3])[:300]
        else:
            # Non-zero exit but no ERROR line — show last few stderr lines
            err_lines = [l for l in proc.stderr.split('\n') if l.strip() and 'NOTICE' not in l]
            err = '; '.join(err_lines[:3])[:300] or f"exit {proc.returncode}"
        return False, err
    return True, ""

def main():
    os.makedirs(STAGING_DIR, exist_ok=True)
    all_files = sorted(f for f in os.listdir(MIGRATIONS_DIR)
                       if f.endswith('.sql') and 'rollback' not in f.lower()
                       and not f.startswith('phase2_') and not f.startswith('phase3_'))
    print(f"=== §6 Fresh migration execution via psql ({len(all_files)} migrations) ===\n")

    # Step 1: Reset fresh DB
    reset_fresh_db()

    # Step 2: Stage all migrations (strip seeds) + execute via psql
    execution_log = []
    failures = 0
    for fname in all_files:
        path = os.path.join(MIGRATIONS_DIR, fname)
        with open(path) as f:
            content = f.read()
        cleaned, stripped = strip_seed_inserts(content)
        staged_path = os.path.join(STAGING_DIR, fname)
        with open(staged_path, 'w') as f:
            f.write(cleaned)
        entry = {'file': fname, 'stripped_inserts': stripped, 'status': None, 'error': None, 'duration_ms': None}
        t0 = time.time()
        ok, err = run_psql(staged_path)
        entry['duration_ms'] = round((time.time() - t0) * 1000, 1)
        if ok:
            entry['status'] = 'SUCCESS'
            s = f", stripped {len(stripped)}" if stripped else ""
            print(f"  [OK]   {fname} ({entry['duration_ms']}ms{s})")
        else:
            entry['status'] = 'FAILED'
            entry['error'] = err
            print(f"  [FAIL] {fname}: {err[:150]}")
            failures += 1
            execution_log.append(entry)
            break
        execution_log.append(entry)

    passed = sum(1 for e in execution_log if e['status'] == 'SUCCESS')
    failed = sum(1 for e in execution_log if e['status'] == 'FAILED')
    total_stripped = sum(len(e['stripped_inserts']) for e in execution_log)
    print(f"\n=== Migration execution summary ===")
    print(f"Applied: {passed} SUCCESS, {failed} FAILED")
    print(f"Total seed INSERTs stripped: {total_stripped}")
    if failed:
        print(f"STOPPED at: {execution_log[-1]['file']}")
        print(f"Error: {execution_log[-1]['error']}")
    with open(f'{EVIDENCE}/migration_execution_log.json', 'w') as f:
        json.dump({'passed': passed, 'failed': failed, 'total_stripped': total_stripped, 'log': execution_log}, f, indent=2)
    print(f"Evidence: {EVIDENCE}/migration_execution_log.json")
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
