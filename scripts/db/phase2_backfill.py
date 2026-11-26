#!/usr/bin/env python3
"""Phase 2: Back-fill the migration ledger for 5 BACK-FILL verdict migrations.

For each of these migrations, the Phase 1 diagnostic verified:
  - Every non-idempotent CREATE target (type/table/policy/function/trigger/
    index/view/column) already exists in the DB.
  - Every INSERT statement has ON CONFLICT DO NOTHING (so it would be a
    no-op if re-run anyway).

Therefore the migration's effects are already in the DB — only the ledger
row is missing. We insert the ledger row WITHOUT re-running the SQL, because
re-running would fail on `create type` / `create policy` duplicates.

After this script runs, these 5 migrations are recorded as applied in the
ledger. The remaining 20 migrations (17 APPLY-AS-IS + 3 APPLY-WITH-GUARDS)
will be handled in Phase 3.

Usage: DATABASE_URL=... python3 scripts/db/phase2_backfill.py [--dry-run]
"""
import sys, os, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/main"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Migrations to back-fill (Phase 1 verdict: BACK-FILL).
# These were verified: all non-idempotent targets already exist in the DB,
# all INSERTs have ON CONFLICT DO NOTHING.
BACKFILL_MIGRATIONS = [
    "0055_phase11_security_fix.sql",
    "0057_phase12_risk_administration.sql",
    "0059_phase13_platform_config.sql",
    "0069_message_reports.sql",
    "0072_phase2_mfa_refund_rpc_agent_scope.sql",
]


def git_show(branch, path):
    result = subprocess.run(
        ["git", "show", f"{branch}:{path}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        raise SystemExit(f"git show {branch}:{path} failed: {result.stderr}")
    return result.stdout


def main():
    dry_run = "--dry-run" in sys.argv

    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Mode: {'DRY-RUN (no changes)' if dry_run else 'WRITE'}")
    print(f"Back-filling {len(BACKFILL_MIGRATIONS)} migrations\n")

    cur = conn.cursor()
    backfilled = 0
    skipped = 0

    for fname in BACKFILL_MIGRATIONS:
        version = os.path.splitext(fname)[0]
        rel_path = f"supabase/migrations/{fname}"

        # Defensive: skip if already in ledger.
        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already in ledger)")
            skipped += 1
            continue

        # Read the SQL (we store a truncated version in the ledger statements
        # column, mirroring apply_migrations.py).
        sql = git_show(BRANCH, rel_path)
        if not sql.strip():
            print(f"  SKIP {version} (empty file)")
            skipped += 1
            continue

        if dry_run:
            print(f"  WOULD-BACKFILL {version} (insert ledger row, no SQL)")
            backfilled += 1
            continue

        # Insert ledger row only — do NOT execute the migration SQL.
        conn.autocommit = False
        try:
            cur.execute(
                "insert into supabase_migrations.schema_migrations "
                "(version, name, statements, tags) values (%s, %s, %s, %s)",
                (version, version, sql[:5000], ['backfill']))
            conn.commit()
            print(f"  BACKFILLED {version} (ledger row inserted, SQL not re-run)")
            backfilled += 1
        except Exception as e:
            conn.rollback()
            print(f"  FAILED {version}: {e}")
            raise
        finally:
            conn.autocommit = True

    print(f"\nDone. Back-filled: {backfilled}, Skipped: {skipped}")

    # Confirm final ledger state
    cur.execute(
        "select version from supabase_migrations.schema_migrations "
        "where version >= '0054' and version <= '0072' "
        "order by version")
    rows = [r[0] for r in cur.fetchall()]
    print(f"\nLedger rows for 0054-0072 now present: {rows}")

    conn.close()


if __name__ == "__main__":
    main()
