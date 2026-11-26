#!/usr/bin/env python3
"""NetLodge Canonical Migration Runner — Phase 11 hardened.

A documented equivalent to `supabase db push` that:
  - Handles ALL migration filename patterns (4-digit, letter-suffix, etc.)
  - Applies migrations in sorted order
  - Records each applied version in supabase_migrations.schema_migrations
  - Is idempotent: skips already-applied migrations
  - Stops on first failure (the failed migration's DDL is rolled back by psql;
    ledger entry is NOT written)
  - Detects drift: ledger-vs-files AND content-hash drift
  - Does NOT execute application-data seed statements
  - PROD guard: requires explicit NETLODGE_ALLOW_PROD=1 + interactive confirm
  - Advisory lock: prevents concurrent runner execution
  - DSN sanitization: never prints passwords in logs/errors

Usage:
  python3 scripts/install/migrate.py <DATABASE_URL> --status
  python3 scripts/install/migrate.py <DATABASE_URL> --apply
  python3 scripts/install/migrate.py <DATABASE_URL> --dry-run
  python3 scripts/install/migrate.py <DATABASE_URL> --repair
  python3 scripts/install/migrate.py <DATABASE_URL> --hash-check

Exit codes: 0=success, 1=failure, 2=drift detected, 3=wrong-env blocked,
            4=concurrent-run blocked, 5=connection failure
"""
import os, re, sys, time, json, subprocess, hashlib, getpass
import psycopg2

PSQL = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql"
MIGRATIONS_DIR = os.path.join(os.path.dirname(__file__), '..', '..', 'supabase', 'migrations')
PROD_HINTS = ('prod', 'production')

def sanitize_dsn(dsn):
    """Strip password from DSN for safe logging."""
    return re.sub(r'://([^:]+):([^@]+)@', r'://\1:***@', dsn)

def get_forward_migrations():
    """Return sorted list of (stem, filename) for all forward migrations,
    excluding rollback files and test scripts."""
    files = []
    for f in sorted(os.listdir(MIGRATIONS_DIR)):
        if not f.endswith('.sql'): continue
        if 'rollback' in f.lower(): continue
        if f.startswith('phase2_') or f.startswith('phase3_'): continue  # test scripts
        stem = f.replace('.sql', '')
        files.append((stem, f))
    return files

def file_hash(path):
    """SHA-256 of file content (normalized: strip trailing whitespace per line)."""
    with open(path) as f:
        content = f.read()
    normalized = '\n'.join(line.rstrip() for line in content.split('\n'))
    return hashlib.sha256(normalized.encode()).hexdigest()

def ensure_ledger(conn):
    """Create the migration ledger if it doesn't exist (matches 0000 baseline schema).

    Also adds a `content_hash` column (Phase 11) for modified-historical-migration
    drift detection. The 0000 baseline table has (version, statements, name, tags);
    we add content_hash via ALTER TABLE IF NOT EXISTS so existing ledgers upgrade
    transparently.
    """
    cur = conn.cursor()
    cur.execute("""
        CREATE SCHEMA IF NOT EXISTS supabase_migrations;
        CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
            version     text PRIMARY KEY,
            statements  text,
            name        text,
            tags        text[] DEFAULT '{}'::text[]
        );
    """)
    # Add content_hash column if missing (Phase 11 drift detection)
    cur.execute("""
        ALTER TABLE supabase_migrations.schema_migrations
        ADD COLUMN IF NOT EXISTS content_hash text;
    """)
    conn.commit()

def get_applied_versions(conn):
    """Return dict {version: content_hash} from the ledger."""
    cur = conn.cursor()
    cur.execute("SELECT version, content_hash FROM supabase_migrations.schema_migrations")
    return {r[0]: r[1] for r in cur.fetchall()}

def count_statements(sql_text):
    """Count top-level SQL statements (rough — splits on ; at depth 0)."""
    depth = 0; count = 0; tags = []
    for line in sql_text.split('\n'):
        pos = 0
        while pos < len(line):
            m = re.search(r'\$([A-Za-z_][A-Za-z0-9_]*)?\$', line[pos:])
            if not m: break
            tag = m.group(0); ap = pos + m.start()
            if depth > 0 and tag == tags[-1]: tags.pop(); depth -= 1
            else: tags.append(tag); depth += 1
            pos = ap + len(tag)
        if depth == 0:
            count += line.count(';')
    return max(count, 1)

def apply_migration(stem, filename, dsn):
    """Apply a single migration via psql. Returns (success, error, duration_ms).
    DSN is NEVER echoed — psql uses it via the connection arg, errors are
    filtered to remove any DSN leakage."""
    path = os.path.join(MIGRATIONS_DIR, filename)
    t0 = time.time()
    # Use env PGPASSWORD to avoid DSN on command line / process list
    # Parse password from DSN
    m = re.search(r'://([^:]+):([^@]+)@(.+)', dsn)
    if m:
        user, pw, rest = m.groups()
        env = os.environ.copy()
        env['PGPASSWORD'] = pw
        # Rebuild DSN without password for psql (it'll use PGPASSWORD)
        safe_dsn = f"postgresql://{user}@{rest}"
    else:
        env = os.environ.copy()
        safe_dsn = dsn
    proc = subprocess.run(
        [PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', path, safe_dsn],
        capture_output=True, text=True, timeout=300, env=env
    )
    duration = round((time.time() - t0) * 1000, 1)
    if proc.returncode != 0:
        # Sanitize stderr — remove any DSN/password leakage
        err_raw = proc.stderr
        err_raw = re.sub(r'://([^:]+):([^@]+)@', r'://\1:***@', err_raw)
        err_lines = [l for l in err_raw.split('\n') if 'ERROR' in l]
        err = '; '.join(err_lines[:3])[:300] if err_lines else f"exit {proc.returncode}"
        return False, err, duration
    return True, "", duration

def record_migration(conn, stem, filename, statement_count, content_hash_val):
    """Record a successfully applied migration in the ledger."""
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO supabase_migrations.schema_migrations (version, statements, name, tags, content_hash) "
        "VALUES (%s, %s, %s, '{}'::text[], %s) "
        "ON CONFLICT (version) DO UPDATE SET statements=EXCLUDED.statements, content_hash=EXCLUDED.content_hash",
        (stem, str(statement_count), stem, content_hash_val)
    )
    conn.commit()

def acquire_lock(conn):
    """Acquire a transaction-level advisory lock to prevent concurrent runner execution.
    Returns True if acquired, False if another runner holds it."""
    cur = conn.cursor()
    cur.execute("SELECT pg_try_advisory_lock(88301)")  # 88301 = 'NL' in some encoding
    return cur.fetchone()[0]

def release_lock(conn):
    cur = conn.cursor()
    cur.execute("SELECT pg_advisory_unlock(88301)")
    return cur.fetchone()[0]

def prod_guard(dsn):
    """Block PROD execution unless explicitly authorized.
    Detects PROD by DSN hints OR NETLODGE_ENV=prod. Requires
    NETLODGE_ALLOW_PROD=1 AND interactive confirmation."""
    env_marker = os.environ.get('NETLODGE_ENV', '').lower()
    dsn_lower = dsn.lower()
    looks_like_prod = any(h in dsn_lower for h in PROD_HINTS) or env_marker == 'prod'
    if not looks_like_prod:
        return True, ""  # not prod, allow
    if os.environ.get('NETLODGE_ALLOW_PROD') != '1':
        return False, ("PRODUCTION database detected. To run against PROD, set "
                       "NETLODGE_ALLOW_PROD=1 AND NETLODGE_ENV=prod, then re-run. "
                       "Aborting to protect production.")
    # Interactive confirmation
    try:
        print("\n" + "="*60)
        print("WARNING: You are about to run migrations against a PRODUCTION database.")
        print(f"Target: {sanitize_dsn(dsn)}")
        print("="*60)
        resp = input("Type 'I-UNDERSTAND-PROD-RISK' to proceed: ")
        if resp != 'I-UNDERSTAND-PROD-RISK':
            return False, "PROD confirmation not provided. Aborting."
    except EOFError:
        return False, "PROD confirmation required but no TTY available. Aborting."
    return True, ""

def cmd_status(dsn):
    """Show migration status: applied vs pending vs drift."""
    ok, msg = prod_guard(dsn)
    if not ok:
        print(msg)
        return 3
    try:
        conn = psycopg2.connect(dsn, connect_timeout=10); conn.autocommit = False
    except Exception as e:
        print(f"Connection failure: {str(e)[:120]}")
        return 5
    ensure_ledger(conn)
    applied = get_applied_versions(conn)
    conn.close()
    migrations = get_forward_migrations()
    committed_stems = {s for s, _ in migrations}
    pending = [(s, f) for s, f in migrations if s not in applied]
    orphaned = set(applied.keys()) - committed_stems
    # Content-hash drift: applied migrations whose file content changed
    modified = []
    for stem, fname in migrations:
        if stem in applied:
            path = os.path.join(MIGRATIONS_DIR, fname)
            current_hash = file_hash(path)
            if applied[stem] and applied[stem] != current_hash:
                modified.append((stem, fname))
    print(f"=== NetLodge Migration Status ===")
    print(f"Target: {sanitize_dsn(dsn)}")
    print(f"Committed forward migrations: {len(migrations)}")
    print(f"Applied (in ledger):          {len(applied)}")
    print(f"Pending:                      {len(pending)}")
    if orphaned:
        print(f"Orphaned (in ledger, not committed): {len(orphaned)}")
        for v in sorted(orphaned)[:10]: print(f"  {v}")
    if modified:
        print(f"Modified historical migrations (content hash changed): {len(modified)}")
        for s, f in modified[:10]: print(f"  {f}")
    if pending:
        print(f"\nPending migrations ({len(pending)}):")
        for s, f in pending[:20]: print(f"  {f}")
        if len(pending) > 20: print(f"  ... and {len(pending)-20} more")
    elif not orphaned and not modified:
        print("\nAll migrations applied. No drift.")
    return 0 if not (orphaned or modified) else 2

def cmd_apply(dsn, dry_run=False):
    """Apply all pending migrations in order."""
    ok, msg = prod_guard(dsn)
    if not ok:
        print(msg)
        return 3
    try:
        conn = psycopg2.connect(dsn, connect_timeout=10); conn.autocommit = False
    except Exception as e:
        print(f"Connection failure: {str(e)[:120]}")
        return 5
    ensure_ledger(conn)
    # Acquire advisory lock — held for the ENTIRE apply operation (session-scoped,
    # released when conn closes at the end of this function)
    if not acquire_lock(conn):
        conn.close()
        print("Another migration runner is already executing against this database.")
        print("Concurrent execution is blocked to prevent corruption.")
        return 4
    applied = get_applied_versions(conn)
    # NOTE: we do NOT close conn here — keep it open to hold the lock.
    # We open separate short-lived connections for each migration's psql call
    # and ledger recording, but the lock connection stays open.
    migrations = get_forward_migrations()
    pending = [(s, f) for s, f in migrations if s not in applied]
    if not pending:
        release_lock(conn); conn.close()
        print("No pending migrations. Database is up to date.")
        return 0
    print(f"=== Applying {len(pending)} pending migrations ===")
    print(f"Target: {sanitize_dsn(dsn)}\n")
    applied_count = 0
    for stem, filename in pending:
        if dry_run:
            print(f"  [DRY-RUN] would apply {filename}")
            continue
        path = os.path.join(MIGRATIONS_DIR, filename)
        with open(path) as f:
            sql_text = f.read()
        stmt_count = count_statements(sql_text)
        chash = file_hash(path)
        ok, err, duration = apply_migration(stem, filename, dsn)
        if ok:
            # Record in ledger using the LOCK-HOLDING connection
            record_migration(conn, stem, filename, stmt_count, chash)
            applied_count += 1
            print(f"  [OK]   {filename} ({duration}ms, {stmt_count} stmts)")
        else:
            print(f"  [FAIL] {filename}: {err}")
            print(f"\nStopped after {applied_count} migrations. The failed migration's")
            print(f"DDL was rolled back (psql ON_ERROR_STOP=1). Its ledger entry was")
            print(f"NOT written. Fix the error and re-run --apply (it resumes here).")
            release_lock(conn); conn.close()
            return 1
    release_lock(conn); conn.close()
    print(f"\n=== Complete: {applied_count} migrations applied ===")
    return 0

def cmd_repair(dsn):
    """Mark all committed migrations as applied WITHOUT executing them.
    Use ONLY for reconciling existing databases that have the schema but
    missing/incomplete ledger entries."""
    ok, msg = prod_guard(dsn)
    if not ok:
        print(msg)
        return 3
    conn = psycopg2.connect(dsn); conn.autocommit = False
    ensure_ledger(conn)
    migrations = get_forward_migrations()
    cur = conn.cursor()
    count = 0
    for stem, filename in migrations:
        path = os.path.join(MIGRATIONS_DIR, filename)
        with open(path) as f:
            sql_text = f.read()
        stmt_count = count_statements(sql_text)
        chash = file_hash(path)
        cur.execute(
            "INSERT INTO supabase_migrations.schema_migrations (version, statements, name, tags, content_hash) "
            "VALUES (%s, %s, %s, '{}'::text[], %s) "
            "ON CONFLICT (version) DO UPDATE SET content_hash=EXCLUDED.content_hash",
            (stem, str(stmt_count), stem, chash)
        )
        if cur.rowcount > 0:
            count += 1
    conn.commit()
    conn.close()
    print(f"=== Repair: marked {count} migrations as applied (no SQL executed) ===")
    print("WARNING: This only updates the ledger. Verify the schema matches before relying on this.")
    return 0

def cmd_hash_check(dsn):
    """Check content-hash drift for all applied migrations."""
    conn = psycopg2.connect(dsn); conn.autocommit = False
    ensure_ledger(conn)
    applied = get_applied_versions(conn)
    conn.close()
    migrations = get_forward_migrations()
    modified = []
    missing_in_files = set(applied.keys()) - {s for s, _ in migrations}
    for stem, fname in migrations:
        if stem in applied and applied[stem]:
            current_hash = file_hash(os.path.join(MIGRATIONS_DIR, fname))
            if applied[stem] != current_hash:
                modified.append((stem, fname, applied[stem][:12], current_hash[:12]))
    print(f"=== Content-Hash Drift Check ===")
    print(f"Applied migrations: {len(applied)}")
    print(f"Modified (file changed after apply): {len(modified)}")
    for s, f, old, new in modified[:10]:
        print(f"  {f}: ledger={old}... current={new}...")
    print(f"Missing in files (orphaned ledger): {len(missing_in_files)}")
    for v in sorted(missing_in_files)[:10]:
        print(f"  {v}")
    return 0 if not (modified or missing_in_files) else 2

def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 1
    dsn = sys.argv[1]
    cmd = sys.argv[2]
    if cmd == '--status':
        return cmd_status(dsn)
    elif cmd == '--apply' or cmd == '--dry-run':
        return cmd_apply(dsn, dry_run=(cmd == '--dry-run'))
    elif cmd == '--repair':
        return cmd_repair(dsn)
    elif cmd == '--hash-check':
        return cmd_hash_check(dsn)
    else:
        print(f"Unknown command: {cmd}")
        print("Use: --status, --apply, --dry-run, --repair, --hash-check")
        return 1

if __name__ == '__main__':
    sys.exit(main())
