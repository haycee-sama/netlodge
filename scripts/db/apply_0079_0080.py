#!/usr/bin/env python3
"""Apply migrations 0079 and 0080 to the TEST DB.

These are the only migrations on the fix branch that haven't been recorded in
the schema_migrations ledger. Both are fully idempotent:
  - 0079: `create or replace function submit_verification_case`
  - 0080: drop policy if exists / revoke / grant / create or replace function

This script reads each migration's SQL from the committed file on the
origin/fix/student-frontend-bugs-and-auth-gaps branch (via `git show`), NOT
from the working tree. The working tree is on `main` and only goes to 0078,
so reading from disk would silently miss these two files.

Each migration is applied in its own transaction. If a migration fails, the
transaction is rolled back and the script aborts immediately — no partial
state, no silent ledger pollution.

Usage: DATABASE_URL=... python3 scripts/db/apply_0079_0080.py
"""
import sys, os, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/fix/student-frontend-bugs-and-auth-gaps"
MIGRATIONS = [
    "0079_verification_submit_for_review.sql",
    "0080_refunds_immutability_and_auth_helpers.sql",
]
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def git_show(branch, path):
    """Return file contents at the given branch ref, with safety check."""
    result = subprocess.run(
        ["git", "show", f"{branch}:{path}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        raise SystemExit(f"git show {branch}:{path} failed: {result.stderr}")
    return result.stdout


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Reading migrations from branch: {BRANCH}\n")

    cur = conn.cursor()
    applied = 0

    for fname in MIGRATIONS:
        version = os.path.splitext(fname)[0]
        rel_path = f"supabase/migrations/{fname}"

        # Already in ledger?
        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already in ledger)")
            continue

        sql = git_show(BRANCH, rel_path)
        if not sql.strip():
            print(f"  SKIP {version} (empty file)")
            continue

        # Apply in a transaction.
        conn.autocommit = False
        try:
            cur.execute(sql)
            # Truncate statements column to 5000 chars (matches apply_migrations.py).
            cur.execute(
                "insert into supabase_migrations.schema_migrations "
                "(version, name, statements, tags) values (%s, %s, %s, %s)",
                (version, version, sql[:5000], []))
            conn.commit()
            print(f"  APPLIED {version}")
            applied += 1
        except Exception as e:
            conn.rollback()
            print(f"  FAILED {version}: {e}")
            raise
        finally:
            conn.autocommit = True

    print(f"\nDone. Applied: {applied}, Skipped: {len(MIGRATIONS) - applied}")
    conn.close()


if __name__ == "__main__":
    main()
