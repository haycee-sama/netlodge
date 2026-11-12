"""Apply ordered NetLodge migrations to the TEST database.

Reads supabase/migrations/*.sql in filename order, applies each in its own
transaction, and records it in supabase_migrations.schema_migrations.
Skips migrations already recorded. Asserts TEST identity before applying.

Usage: DATABASE_URL=... python3 scripts/db/apply_migrations.py
"""
import sys, os, glob
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

MIG_DIR = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "supabase", "migrations"))


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST: {ident['project_ref']}")

    files = sorted(glob.glob(os.path.join(MIG_DIR, "*.sql")))
    # skip the baseline (already applied in Phase 2)
    files = [f for f in files if os.path.basename(f) != "0000_reset_baseline.sql"]
    print(f"Found {len(files)} migration(s) to apply.")

    cur = conn.cursor()
    applied = 0; skipped = 0
    for path in files:
        version = os.path.splitext(os.path.basename(path))[0]
        # check if already recorded
        cur.execute("select 1 from supabase_migrations.schema_migrations where version=%s", (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already applied)")
            skipped += 1
            continue
        sql = open(path).read()
        # apply in a transaction
        conn.autocommit = False
        try:
            cur.execute(sql)
            cur.execute(
                "insert into supabase_migrations.schema_migrations (version, name, statements, tags) "
                "values (%s, %s, %s, %s)",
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
    print(f"\nDone. Applied: {applied}, Skipped: {skipped}")
    conn.close()


if __name__ == "__main__":
    main()
