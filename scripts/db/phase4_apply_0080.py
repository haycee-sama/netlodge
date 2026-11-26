#!/usr/bin/env python3
"""Phase 4: Apply 0080 with a patched function signature.

Migration 0080 declares its 4 helper functions with a parameter that has a
default value (p_user_id uuid default auth.uid()) followed by one without
(p_booking_id uuid). PostgreSQL rejects this: "input parameters after one
with a default value must also have defaults".

This script applies 0080 with a minimal transform: add `default null` to the
second parameter of each function. The transform is mechanical and only
touches function signatures — the bodies are unchanged. The original (un-
patched) SQL is stored in the ledger statements column for traceability.

Reads 0080 from origin/fix/student-frontend-bugs-and-auth-gaps.

Usage: DATABASE_URL=... python3 scripts/db/phase4_apply_0080.py
"""
import sys, os, re, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/fix/student-frontend-bugs-and-auth-gaps"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FNAME = "0080_refunds_immutability_and_auth_helpers.sql"


def git_show(branch, path):
    r = subprocess.run(
        ["git", "show", f"{branch}:{path}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if r.returncode != 0:
        raise SystemExit(f"git show {branch}:{path} failed: {r.stderr}")
    return r.stdout


# Pattern: "p_user_id uuid default auth.uid(),\n  p_<name> <type>"  (second
# parameter has no default). We add " default null" before the next comma/
# close-paren.
# This matches "  p_<word> <type>\n)" or "  p_<word> <type>,"
SECOND_PARAM_RE = re.compile(
    r'(\bcreate\s+or\s+replace\s+function\s+public\.\w+\s*\(\s*'
    r'p_user_id\s+\w+\s+default\s+auth\.uid\(\)\s*,\s*'
    r'p_\w+\s+\w+)(\s*\))',
    re.I | re.S
)


def patch_0080(sql):
    """Add `default null` to the second parameter of each function in 0080."""
    n_patched = 0

    def repl(m):
        nonlocal n_patched
        n_patched += 1
        return m.group(1) + ' default null' + m.group(2)

    patched = SECOND_PARAM_RE.sub(repl, sql)
    return patched, n_patched


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Reading migration from: {BRANCH}:{FNAME}\n")

    cur = conn.cursor()
    version = os.path.splitext(FNAME)[0]

    # Skip if already in ledger.
    cur.execute(
        "select 1 from supabase_migrations.schema_migrations where version=%s",
        (version,))
    if cur.fetchone():
        print(f"SKIP {version} (already in ledger)")
        conn.close()
        return

    original_sql = git_show(BRANCH, f"supabase/migrations/{FNAME}")
    if not original_sql.strip():
        print(f"SKIP {version} (empty file)")
        conn.close()
        return

    patched_sql, n = patch_0080(original_sql)
    print(f"Patched {n} function signatures (added `default null` to 2nd parameter)\n")

    conn.autocommit = False
    try:
        cur.execute(patched_sql)
        # Store ORIGINAL (unpatched) SQL in ledger — the ledger should
        # reflect what the migration file says. The patch is documented in
        # the tags.
        cur.execute(
            "insert into supabase_migrations.schema_migrations "
            "(version, name, statements, tags) values (%s, %s, %s, %s)",
            (version, version, original_sql[:5000],
             ['phase4', 'patched-second-param-default']))
        conn.commit()
        print(f"APPLIED {version}")
    except Exception as e:
        conn.rollback()
        print(f"FAILED {version}: {e}")
        raise
    finally:
        conn.autocommit = True

    conn.close()


if __name__ == "__main__":
    main()
