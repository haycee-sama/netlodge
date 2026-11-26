#!/usr/bin/env python3
"""Phase 4 §2 — Restore missing migration SQL files (0079, 0080) from TEST DB.

These two migrations are in the supabase_migrations.schema_migrations
ledger but their SQL files are missing from supabase/migrations/ in the
repository. The directive requires "every migration applied to TEST is
represented in the repository." We extract the statements column (which
holds the original SQL captured at apply time) and write it to disk.

This is additive only — does not modify any existing migration file.
"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT_DIR = "/home/z/my-project/netlodge/supabase/migrations"
MIGRATIONS = [
    ("0079_verification_submit_for_review", "0079_verification_submit_for_review.sql"),
    ("0080_refunds_immutability_and_auth_helpers", "0080_refunds_immutability_and_auth_helpers.sql"),
]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    os.makedirs(OUT_DIR, exist_ok=True)
    cur = conn.cursor()
    for version, fname in MIGRATIONS:
        cur.execute("select statements from supabase_migrations.schema_migrations where version=%s", (version,))
        row = cur.fetchone()
        if not row or not row[0]:
            print(f"  SKIP {fname}: no statements captured in ledger")
            continue
        out_path = os.path.join(OUT_DIR, fname)
        # Do not overwrite if file already exists (shouldn't, but be safe)
        if os.path.exists(out_path):
            print(f"  SKIP {fname}: file already exists at {out_path}")
            continue
        with open(out_path, 'w') as f:
            f.write(row[0])
        print(f"  WROTE {fname} ({len(row[0])} bytes)")
    conn.close()


if __name__ == "__main__":
    main()
