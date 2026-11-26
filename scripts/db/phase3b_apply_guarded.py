#!/usr/bin/env python3
"""Phase 3b: Apply 3 APPLY-WITH-GUARDS migrations (0054, 0070, 0071) with
idempotency guards injected, so they can be re-applied to a partially-drifted
DB without failing on already-existing objects.

Strategy:
  - For each migration, read the original SQL from origin/main.
  - Transform each non-idempotent statement:
      * create type X ...     -> wrapped in DO $$ BEGIN ... EXCEPTION WHEN
                                 duplicate_object THEN NULL; END $$;
      * create table X ...    -> prefix "create" with "create" + " if not
                                 exists"  (PG supports IF NOT EXISTS for tables)
      * create policy X on T  -> prepend "drop policy if exists X on T;"
      * create index X        -> inject "if not exists" before name (PG supports)
      * create trigger X      -> prepend "drop trigger if exists X on T;"
                                 (need to parse the ON table to know target)
      * create function       -> already handled by "or replace" if present;
                                 otherwise prepend "drop function if exists X();"
                                 (signature matters — risky; rely on
                                 create or replace presence in these migrations)
  - Execute the transformed SQL in a single transaction per migration.
  - Record ledger row only on success.

Usage: DATABASE_URL=... python3 scripts/db/phase3b_apply_guarded.py
"""
import sys, os, re, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/main"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Order: 0054 first (creates types/tables/policies other migrations might
# depend on), then 0070 and 0071. 0071 must run before 0074 (which references
# public.refunds type), so 0071 needs to be applied before phase3a resumes.
GUARDED_MIGRATIONS = [
    "0054_phase11_support_operations.sql",
    "0070_review_images_message_attachments.sql",
    "0071_phase14_critical_schema_rls_fixes.sql",
]


def git_show(branch, path):
    r = subprocess.run(
        ["git", "show", f"{branch}:{path}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if r.returncode != 0:
        raise SystemExit(f"git show {branch}:{path} failed: {r.stderr}")
    return r.stdout


# Dollar-quote-aware statement splitter (same as phase1_diagnose.py).
def split_statements(sql):
    """Split SQL into top-level statements.

    Respects $$ ... $$ dollar-quoting AND -- line comments: a ';' inside a
    line comment is NOT a statement terminator. (Block comments /* ... */
    are not handled — none of our migrations use them mid-statement.)
    """
    stmts = []
    i, n = 0, len(sql)
    cur = []
    while i < n:
        # Line comment: copy through to end of line without splitting.
        if sql[i] == '-' and i + 1 < n and sql[i+1] == '-':
            eol = sql.find('\n', i)
            if eol == -1:
                cur.append(sql[i:])
                i = n
            else:
                cur.append(sql[i:eol+1])
                i = eol + 1
            continue
        # Dollar-quote tag $$ or $tag$
        m = re.search(r'\$[A-Za-z_]*\$', sql[i:])
        if m and m.start() == 0:
            tag = m.group(0)
            cur.append(tag)
            i += len(tag)
            close_idx = sql.find(tag, i)
            if close_idx == -1:
                cur.append(sql[i:])
                i = n
            else:
                cur.append(sql[i:close_idx + len(tag)])
                i = close_idx + len(tag)
        elif sql[i] == ';':
            stmt = ''.join(cur).strip()
            if stmt:
                stmts.append(stmt)
            cur = []
            i += 1
        else:
            cur.append(sql[i])
            i += 1
    tail = ''.join(cur).strip()
    if tail:
        stmts.append(tail)
    return stmts


def guard_statement(stmt):
    """Return a guarded version of a non-idempotent CREATE statement.

    Returns the original statement unchanged if it's already idempotent
    or we don't know how to guard it (caller will see it fail and report).
    """
    s = strip_leading_comments(stmt)
    # Preserve original for cases we don't transform
    original = stmt

    # If after stripping comments the statement is empty, return as-is.
    if not s:
        return original

    # CREATE TYPE — wrap in exception handler using EXECUTE (DDL is not
    # allowed directly inside a PL/pgSQL BEGIN block; must use EXECUTE).
    # Also escape single quotes in the SQL by doubling them for the string literal.
    m = re.match(r'^create\s+type\s+(?:public\.)?(\w+)\s', s, re.I)
    if m:
        escaped = s.replace("'", "''")
        return f"DO $$ BEGIN EXECUTE '{escaped}'; EXCEPTION WHEN duplicate_object THEN NULL; END $$;"

    # CREATE TABLE — inject IF NOT EXISTS if not already present.
    m = re.match(r'^create\s+table\s+((?:if\s+not\s+exists\s+)?)(?:public\.)?(\w+)', s, re.I)
    if m:
        if m.group(1):  # already has "if not exists"
            return s
        return re.sub(r'^create\s+table\s+', 'create table if not exists ', s, count=1, flags=re.I)

    # CREATE POLICY — prepend DROP POLICY IF EXISTS on the correct relation.
    # The relation can be in any schema (public.X or storage.objects).
    m = re.match(
        r'^create\s+policy\s+["\']?(\w+)["\']?\s+on\s+((?:\w+)\.(?:\w+)|\w+)',
        s, re.I)
    if m:
        pol_name = m.group(1)
        rel_name = m.group(2)  # full schema.table or just table
        return f"drop policy if exists {pol_name} on {rel_name}; {s}"

    # CREATE INDEX — inject IF NOT EXISTS if not already present.
    m = re.match(r'^create\s+(unique\s+)?index\s+((?:if\s+not\s+exists\s+)?)(\w+)', s, re.I)
    if m:
        if m.group(2):  # already has "if not exists"
            return s
        return re.sub(r'^(create\s+(?:unique\s+)?index\s+)', r'\1if not exists ', s, count=1, flags=re.I)

    # CREATE TRIGGER — prepend DROP TRIGGER IF EXISTS on the correct relation.
    m = re.match(
        r'^create\s+(?:constraint\s+)?trigger\s+(\w+)\s+on\s+((?:\w+)\.(?:\w+)|\w+)',
        s, re.I)
    if m:
        trg_name = m.group(1)
        rel_name = m.group(2)
        return f"drop trigger if exists {trg_name} on {rel_name}; {s}"

    # CREATE FUNCTION without OR REPLACE — leave as-is (signature-aware drop
    # is risky; our migrations use OR REPLACE).
    m = re.match(r'^create\s+function\s+(?:public\.)?(\w+)\s*\(', s, re.I)
    if m and not re.match(r'^create\s+or\s+replace\s+function', s, re.I):
        return original

    # CREATE VIEW without OR REPLACE — prepend DROP VIEW IF EXISTS
    m = re.match(r'^create\s+view\s+(?:public\.)?(\w+)', s, re.I)
    if m and not re.match(r'^create\s+or\s+replace\s+view', s, re.I):
        return f"drop view if exists public.{m.group(1)}; {s}"

    # Default: return unchanged
    return original


def strip_leading_comments(s):
    """Strip ALL leading line comments and block comments from s."""
    s = s.lstrip()
    while True:
        if s.startswith('--'):
            nl = s.find('\n')
            if nl == -1:
                return ''
            s = s[nl+1:].lstrip()
        elif s.startswith('/*'):
            end = s.find('*/')
            if end == -1:
                return ''
            s = s[end+2:].lstrip()
        else:
            return s


def transform_migration(sql):
    """Apply guards to every non-idempotent CREATE in the migration."""
    stmts = split_statements(sql)
    out = []
    n_transformed = 0
    for stmt in stmts:
        peek = strip_leading_comments(stmt)
        first_word = peek.split(None, 1)[0].lower() if peek.split() else ''

        if first_word == 'create':
            guarded = guard_statement(stmt)
            if guarded != stmt:
                n_transformed += 1
            out.append(guarded)
        else:
            out.append(stmt)
    return ';\n'.join(out) + ';', n_transformed


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Reading migrations from: {BRANCH}")
    print(f"Applying {len(GUARDED_MIGRATIONS)} APPLY-WITH-GUARDS migrations\n")

    cur = conn.cursor()
    applied = 0
    skipped = 0

    for fname in GUARDED_MIGRATIONS:
        version = os.path.splitext(fname)[0]
        rel_path = f"supabase/migrations/{fname}"

        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already in ledger)")
            skipped += 1
            continue

        original_sql = git_show(BRANCH, rel_path)
        if not original_sql.strip():
            print(f"  SKIP {version} (empty file)")
            skipped += 1
            continue

        guarded_sql, n = transform_migration(original_sql)
        print(f"  Applying {version} ({n} statements guarded)...")

        conn.autocommit = False
        try:
            cur.execute(guarded_sql)
            # Store ORIGINAL (unguarded) SQL in ledger — the ledger should
            # reflect what the migration file says, not the runtime transform.
            cur.execute(
                "insert into supabase_migrations.schema_migrations "
                "(version, name, statements, tags) values (%s, %s, %s, %s)",
                (version, version, original_sql[:5000], ['phase3b', 'guarded']))
            conn.commit()
            print(f"    APPLIED {version}")
            applied += 1
        except Exception as e:
            conn.rollback()
            print(f"    FAILED {version}: {e}")
            raise
        finally:
            conn.autocommit = True

    print(f"\nDone. Applied: {applied}, Skipped: {skipped}")
    conn.close()


if __name__ == "__main__":
    main()
