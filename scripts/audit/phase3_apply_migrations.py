#!/usr/bin/env python3
"""Phase 3 — Apply security migrations to TEST database.

Applies migrations 0086 through 0090 in order, recording each in the
supabase_migrations.schema_migrations ledger. Each migration is wrapped
in a transaction; on failure the transaction is rolled back and the
script stops with a non-zero exit code.
"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

MIGRATIONS_DIR = "/home/z/my-project/download/migrations/phase3_security"
MIGRATIONS = [
    "0086_revoke_anon_function_execute.sql",
    "0087_revoke_destructive_privs.sql",
    "0088_force_rls_selective.sql",
    "0089_storage_bucket_hardening.sql",
    "0090_fix_get_user_balance.sql",
]


def ledger_record(cur, version, name):
    cur.execute("""
        insert into supabase_migrations.schema_migrations (version, name, tags, statements)
        values (%s, %s, %s, %s)
        on conflict (version) do nothing
    """, (version, name, ["phase3", "security"], None))


def main():
    conn = db_connect.connect(session_mode=True)
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    print(f"Applying {len(MIGRATIONS)} Phase 3 security migrations...\n")

    applied = []
    failed = None
    for fname in MIGRATIONS:
        path = os.path.join(MIGRATIONS_DIR, fname)
        if not os.path.exists(path):
            print(f"  MISSING: {path}")
            sys.exit(1)
        sql = open(path).read()
        version = fname.replace(".sql", "")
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
