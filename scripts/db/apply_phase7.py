"""Apply Phase 7 forward migrations to the TEST database.
Idempotent: migrations already in the ledger are skipped.
Usage: DATABASE_URL=... python3 scripts/db/apply_phase7.py
"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

MIG_DIR = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "supabase", "migrations"))

FORWARD_MIGRATIONS = [
    "0108_fk_index_coverage.sql",
]


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST: {ident['project_ref']}")

    cur = conn.cursor()
    applied = 0; skipped = 0; failed = 0

    for fname in FORWARD_MIGRATIONS:
        path = os.path.join(MIG_DIR, fname)
        if not os.path.exists(path):
            print(f"  MISSING {fname} — aborting")
            raise SystemExit(1)
        version = os.path.splitext(fname)[0]

        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already applied)")
            skipped += 1
            continue

        sql = open(path).read()
        conn.autocommit = False
        try:
            cur.execute(sql)
            cur.execute(
                "insert into supabase_migrations.schema_migrations "
                "(version, name, statements, tags) values (%s, %s, %s, %s)",
                (version, version, sql[:5000], ["phase7"]))
            conn.commit()
            print(f"  APPLIED {version}")
            applied += 1
        except Exception as e:
            conn.rollback()
            print(f"  FAILED {version}: {e}")
            failed += 1
            raise
        finally:
            conn.autocommit = True

    print(f"\nPhase 7 apply complete. Applied: {applied}, Skipped: {skipped}, Failed: {failed}")
    conn.close()


if __name__ == "__main__":
    main()
