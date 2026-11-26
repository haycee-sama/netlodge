#!/usr/bin/env python3
"""Phase 3a: Apply the 17 APPLY-AS-IS migrations in order.

These migrations were verified by Phase 1 to be either:
  - Fully idempotent (no non-idempotent statements), OR
  - All non-idempotent targets are MISSING (so applying is safe — no
    duplicate errors)

Each migration runs in its own transaction with rollback on failure. If any
migration fails, the script aborts immediately — no partial state, no
silent ledger pollution.

Reads SQL from origin/main (committed files), not the working tree, so the
working-tree branch state doesn't matter.

Usage: DATABASE_URL=... python3 scripts/db/phase3a_apply_as_is.py
"""
import sys, os, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/main"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Phase 1 verdict: APPLY-AS-IS — 17 migrations.
# Order matters: apply in numeric order to preserve dependency chain.
APPLY_AS_IS = [
    "0056_phase11_severity_cast_fix.sql",
    "0058_phase12_severity_cast_fix.sql",
    "0060_technical_debt_closure.sql",
    "0061_phase1_identity_authz_repairs.sql",
    "0062_phase2_avatars_bucket.sql",
    "0063_phase1_hotfix_phone_confirmed_at.sql",
    "0064_fix_get_booking_pricing_ambiguous_column.sql",
    "0065_phase8_security_hardening.sql",
    "0066_revoke_admin_rpc_exec_from_authenticated.sql",
    "0067_fix_status_history_changed_by_nullable.sql",
    "0068_phase3_schema_gaps.sql",
    "0073_phase3_permission_catalogue_completion.sql",
    "0074_phase6_verification_enforcement_audit_completeness.sql",
    "0075_phase8_service_worker_role.sql",
    "0076_phase9_remaining_spec_tables.sql",
    "0077_audit_log_user_agent_correlation_id.sql",
    "0078_fix_payment_rpc_bugs.sql",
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
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Reading migrations from: {BRANCH}")
    print(f"Applying {len(APPLY_AS_IS)} APPLY-AS-IS migrations in order\n")

    cur = conn.cursor()
    applied = 0
    skipped = 0
    failed = None

    for fname in APPLY_AS_IS:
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

        sql = git_show(BRANCH, rel_path)
        if not sql.strip():
            print(f"  SKIP {version} (empty file)")
            skipped += 1
            continue

        # Apply in a transaction.
        conn.autocommit = False
        try:
            cur.execute(sql)
            cur.execute(
                "insert into supabase_migrations.schema_migrations "
                "(version, name, statements, tags) values (%s, %s, %s, %s)",
                (version, version, sql[:5000], ['phase3a']))
            conn.commit()
            print(f"  APPLIED {version}")
            applied += 1
        except Exception as e:
            conn.rollback()
            print(f"  FAILED {version}: {e}")
            failed = (version, str(e))
            raise
        finally:
            conn.autocommit = True

    print(f"\nDone. Applied: {applied}, Skipped: {skipped}")
    conn.close()

    if failed:
        print(f"\n*** STOPPED at {failed[0]}: {failed[1]}")
        sys.exit(1)


if __name__ == "__main__":
    main()
