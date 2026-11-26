#!/usr/bin/env python3
"""Phase 4 — Apply marketplace migrations 0091-0095 to TEST."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

MIGRATIONS_DIR = "/home/z/my-project/download/migrations/phase4_marketplace"
MIGRATIONS = [
    "0091_install_btree_gist_resolve_overlap.sql",
    "0092_booking_items_gist_exclusion.sql",
    "0093_property_ownership_transfer.sql",
    "0094_update_create_booking_add_batch_expiry.sql",
    "0095_units_inventory_hardening.sql",
]


def ledger_record(cur, version, name):
    cur.execute("""
        insert into supabase_migrations.schema_migrations (version, name, tags, statements)
        values (%s, %s, %s, %s)
        on conflict (version) do nothing
    """, (version, name, ["phase4", "marketplace"], None))


def main():
    conn = db_connect.connect(session_mode=True)
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    print(f"Applying {len(MIGRATIONS)} Phase 4 migrations...\n")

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
    print("All Phase 4 migrations applied successfully.")
    conn.close()


if __name__ == "__main__":
    main()
