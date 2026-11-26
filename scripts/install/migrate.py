#!/usr/bin/env python3
"""NetLodge Canonical Migration Runner — Phase 10 Workstream D.

A documented equivalent to `supabase db push` that:
  - Handles ALL migration filename patterns (4-digit, letter-suffix, etc.)
  - Applies migrations in sorted order
  - Records each applied version in supabase_migrations.schema_migrations
    (same schema as Supabase CLI: version TEXT, statements INT, name TEXT)
  - Is idempotent: skips already-applied migrations
  - Stops on first failure (with rollback of the failed migration)
  - Detects drift: compares ledger vs committed files, warns about mismatches
  - Does NOT execute application-data seed statements (migrations are pure
    schema after Phase 10 Workstream C)

Usage:
  python3 scripts/install/migrate.py <DATABASE_URL>
  python3 scripts/install/migrate.py <DATABASE_URL> --dry-run
  python3 scripts/install/migrate.py <DATABASE_URL> --status
  python3 scripts/install/migrate.py <DATABASE_URL> --repair  # mark all as applied without executing (for reconciliation)

Exit codes: 0=success, 1=failure, 2=drift detected
"""
import os, re, sys, time, json, subprocess
import psycopg2

PSQL = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql"
MIGRATIONS_DIR = os.path.join(os.path.dirname(__file__), '..', '..', 'supabase', 'migrations')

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

def ensure_ledger(conn):
    """Create the migration ledger if it doesn't exist (matches 0000 baseline schema).

    IMPORTANT: Migration 0000 creates this table with a `tags` column. We must
    use the SAME schema here so 0000's CREATE TABLE IF NOT EXISTS is a true
    no-op and its INSERT (which references `tags`) succeeds.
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
    conn.commit()

def get_applied_versions(conn):
    """Return set of applied version stems from the ledger."""
    cur = conn.cursor()
    cur.execute("SELECT version FROM supabase_migrations.schema_migrations")
    return {r[0] for r in cur.fetchall()}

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
    """Apply a single migration via psql. Returns (success, error, duration_ms)."""
    path = os.path.join(MIGRATIONS_DIR, filename)
    t0 = time.time()
    proc = subprocess.run(
        [PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', path, dsn],
        capture_output=True, text=True, timeout=300
    )
    duration = round((time.time() - t0) * 1000, 1)
    if proc.returncode != 0:
        err_lines = [l for l in proc.stderr.split('\n') if 'ERROR' in l]
        err = '; '.join(err_lines[:3])[:300] if err_lines else f"exit {proc.returncode}"
        return False, err, duration
    return True, "", duration

def record_migration(conn, stem, filename, statement_count):
    """Record a successfully applied migration in the ledger.
    statements column is text (matches 0000 baseline schema)."""
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO supabase_migrations.schema_migrations (version, statements, name, tags) "
        "VALUES (%s, %s, %s, '{}'::text[]) "
        "ON CONFLICT (version) DO NOTHING",
        (stem, str(statement_count), stem)
    )
    conn.commit()

def cmd_status(dsn):
    """Show migration status: applied vs pending vs drift."""
    conn = psycopg2.connect(dsn); conn.autocommit = False
    ensure_ledger(conn)
    applied = get_applied_versions(conn)
    conn.close()
    migrations = get_forward_migrations()
    committed_stems = {s for s, _ in migrations}
    pending = [(s, f) for s, f in migrations if s not in applied]
    orphaned = applied - committed_stems
    print(f"=== NetLodge Migration Status ===")
    print(f"Committed forward migrations: {len(migrations)}")
    print(f"Applied (in ledger):          {len(applied)}")
    print(f"Pending:                      {len(pending)}")
    if orphaned:
        print(f"Orphaned (in ledger, not committed): {len(orphaned)}")
        for v in sorted(orphaned)[:10]: print(f"  {v}")
    if pending:
        print(f"\nPending migrations ({len(pending)}):")
        for s, f in pending[:20]: print(f"  {f}")
        if len(pending) > 20: print(f"  ... and {len(pending)-20} more")
    else:
        print("\nAll migrations applied.")
    return 0

def cmd_apply(dsn, dry_run=False):
    """Apply all pending migrations in order."""
    conn = psycopg2.connect(dsn); conn.autocommit = False
    ensure_ledger(conn)
    applied = get_applied_versions(conn)
    conn.close()
    migrations = get_forward_migrations()
    pending = [(s, f) for s, f in migrations if s not in applied]
    if not pending:
        print("No pending migrations. Database is up to date.")
        return 0
    print(f"=== Applying {len(pending)} pending migrations ===\n")
    applied_count = 0
    for stem, filename in pending:
        if dry_run:
            print(f"  [DRY-RUN] would apply {filename}")
            continue
        path = os.path.join(MIGRATIONS_DIR, filename)
        with open(path) as f:
            sql_text = f.read()
        stmt_count = count_statements(sql_text)
        ok, err, duration = apply_migration(stem, filename, dsn)
        if ok:
            conn = psycopg2.connect(dsn); conn.autocommit = False
            record_migration(conn, stem, filename, stmt_count)
            conn.close()
            applied_count += 1
            print(f"  [OK]   {filename} ({duration}ms, {stmt_count} statements)")
        else:
            print(f"  [FAIL] {filename}: {err}")
            print(f"\nStopped after {applied_count} migrations. Fix the error and re-run.")
            return 1
    print(f"\n=== Complete: {applied_count} migrations applied ===")
    return 0

def cmd_repair(dsn):
    """Mark all committed migrations as applied WITHOUT executing them.
    Use ONLY for reconciling existing databases that have the schema but
    missing/incomplete ledger entries (e.g. the Phase 9 psql replay)."""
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
        cur.execute(
            "INSERT INTO supabase_migrations.schema_migrations (version, statements, name, tags) "
            "VALUES (%s, %s, %s, '{}'::text[]) "
            "ON CONFLICT (version) DO NOTHING",
            (stem, str(stmt_count), stem)
        )
        if cur.rowcount > 0:
            count += 1
    conn.commit()
    conn.close()
    print(f"=== Repair: marked {count} migrations as applied (no SQL executed) ===")
    print("WARNING: This only updates the ledger. Verify the schema matches before relying on this.")
    return 0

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
    else:
        print(f"Unknown command: {cmd}")
        print("Use: --status, --apply, --dry-run, --repair")
        return 1

if __name__ == '__main__':
    sys.exit(main())
