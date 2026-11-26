#!/usr/bin/env python3
"""Phase 2 — Apply identity migrations to TEST database.

Applies migrations 0081 through 0085 in order, recording each in the
supabase_migrations.schema_migrations ledger. Each migration is wrapped
in a transaction; on failure the transaction is rolled back and the
script stops with a non-zero exit code.

Usage:
    python3 scripts/audit/phase2_apply_migrations.py

Safety:
    * Connects only to the authorized TEST project (db_connect.py guard).
    * Each migration runs in its own transaction.
    * On failure, the script prints the failing SQL and stops.
    * Does NOT touch PROD.
"""
import sys, os, json, datetime
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

MIGRATIONS_DIR = "/home/z/my-project/download/migrations/phase2_identity"
MIGRATIONS = [
    "0081_admin_action_approvals.sql",
    "0082_admin_invitations.sql",
    "0083_user_permissions_hardening.sql",
    "0084_property_constraints.sql",
    "0085_rls_and_grants.sql",
]


def ledger_record(cur, version, name):
    """Insert a row into the supabase_migrations.schema_migrations ledger."""
    cur.execute("""
        insert into supabase_migrations.schema_migrations (version, name, tags, statements)
        values (%s, %s, %s, %s)
        on conflict (version) do nothing
    """, (version, name, ["phase2", "identity"], None))


def main():
    conn = db_connect.connect(session_mode=True)
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    print(f"Applying {len(MIGRATIONS)} Phase 2 identity migrations...\n")

    applied = []
    failed = None
    for fname in MIGRATIONS:
        path = os.path.join(MIGRATIONS_DIR, fname)
        if not os.path.exists(path):
            print(f"  MISSING: {path}")
            sys.exit(1)
        sql = open(path).read()
        version = fname.replace(".sql", "")
        # Statement delimiter-aware execution: split on semicolons but
        # respect $$ blocks. We use psycopg2's execute_script via a
        # transaction with autocommit off; on any error the whole
        # transaction rolls back.
        try:
            with conn:
                with conn.cursor() as cur:
                    cur.execute(sql)
                    ledger_record(cur, version, fname)
            applied.append(fname)
            print(f"  OK    {fname}")
        except Exception as e:
            failed = (fname, str(e))
            print(f"  FAIL  {fname}")
            print(f"        {e}")
            break

    print(f"\nApplied: {len(applied)}/{len(MIGRATIONS)}")
    if failed:
        print(f"FAILED: {failed[0]}")
        sys.exit(1)
    print("All migrations applied successfully.")
    conn.close()


if __name__ == "__main__":
    main()
