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
    # The baseline (0000_reset_baseline.sql) creates the migration ledger
    # (supabase_migrations.schema_migrations) and records itself. It is
    # idempotent (CREATE SCHEMA/TABLE IF NOT EXISTS + ON CONFLICT DO UPDATE),
    # so it is safe to apply on every environment — including fresh databases,
    # where it is REQUIRED (without it the ledger does not exist and the
    # `select 1 from supabase_migrations.schema_migrations ...` check below
    # fails on the first migration). The previous skip was a Phase-2
    # optimisation that breaks fresh-install replay; it is removed here.
    # Exclude manual rollback files. By convention (see
    # docs/phase-reports/phase11_historical_migration_policy.md §2.2 and the
    # headers of every *_rollback.sql), rollback files are disaster-recovery
    # artifacts intended to be applied BY HAND only if a forward migration was
    # applied in error. They sort immediately after their forward counterpart
    # (e.g. 0087_revoke_destructive_privs.sql then 0087_rollback.sql), so
    # applying them in a normal replay would immediately undo the forward
    # migration — breaking the policy's own §2.1 principle that "a fresh
    # install must apply every migration in order without failure" and, for
    # 0087, re-granting ALL privileges to anon on sensitive tables.
    files = [f for f in files if not os.path.basename(f).endswith("_rollback.sql")]
    # Exclude diagnostic / verification query scripts. These are read-only
    # psql-formatted test suites, NOT schema migrations:
    #   - phase2_verification_queries.sql — uses psql meta-commands
    #     (\set, \pset, \echo) which are NOT valid SQL for psycopg2 and would
    #     crash the runner.
    #   - phase3_security_tests.sql — pure SELECT CASE WHEN ... 'PASS/FAIL'
    #     queries; would execute harmlessly but pollute the migration ledger
    #     and are not schema changes.
    # Both sort last (non-numeric prefix) and must never be counted as forward
    # schema migrations. See docs/api/P2_MIGRATION_RUNNER_VERIFICATION.md.
    DIAGNOSTIC_FILES = {
        "phase2_verification_queries.sql",
        "phase3_security_tests.sql",
    }
    files = [f for f in files if os.path.basename(f) not in DIAGNOSTIC_FILES]
    print(f"Found {len(files)} migration(s) to apply "
          f"(rollback + diagnostic files excluded).")

    cur = conn.cursor()
    applied = 0; skipped = 0

    # On a truly fresh database, the migration ledger
    # (supabase_migrations.schema_migrations) does not exist yet — it is
    # created by 0000_reset_baseline.sql. The check below would fail with
    # "relation does not exist" before we ever get to apply 0000.
    # Fix: check if the ledger exists; if not, apply 0000 first.
    cur.execute("""
        SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'supabase_migrations'
            AND table_name = 'schema_migrations'
        )
    """)
    ledger_exists = cur.fetchone()[0]

    if not ledger_exists:
        # Apply 0000_reset_baseline.sql first — it creates the ledger
        baseline_path = None
        for f in files:
            if os.path.basename(f).startswith("0000_reset_baseline"):
                baseline_path = f
                break
        if baseline_path:
            version = os.path.splitext(os.path.basename(baseline_path))[0]
            sql = open(baseline_path).read()
            conn.autocommit = False
            try:
                cur.execute(sql)
                # The baseline itself inserts its version into the ledger
                # (ON CONFLICT DO UPDATE). Verify it's there:
                cur.execute(
                    "select 1 from supabase_migrations.schema_migrations where version=%s",
                    (version,))
                if not cur.fetchone():
                    cur.execute(
                        "insert into supabase_migrations.schema_migrations "
                        "(version, name, statements, tags) values (%s, %s, %s, %s)",
                        (version, version, sql[:5000], []))
                conn.commit()
                print(f"  APPLIED {version} (baseline — created ledger)")
                applied += 1
            except Exception as e:
                conn.rollback()
                print(f"  FAILED {version}: {e}")
                raise
            finally:
                conn.autocommit = True
            # Remove baseline from the file list so it isn't processed again
            files = [f for f in files if f != baseline_path]

    for path in files:
        version = os.path.splitext(os.path.basename(path))[0]
        # check if already recorded
        cur.execute("select 1 from supabase_migrations.schema_migrations where version=%s", (version,))
        if cur.fetchone():
            print(f"  SKIP {version} (already applied)")
            skipped += 1
            continue
        sql = open(path).read()
        # Some migrations are intentionally comment-only (their DDL was
        # relocated to bootstrap/reference_data.sql in Phase 10). psycopg2
        # raises "can't execute an empty query" for these. Strip comments
        # and whitespace; if nothing remains, record as applied and skip.
        import re
        stripped = re.sub(r'--.*$', '', sql, flags=re.MULTILINE)
        stripped = stripped.strip().replace(';', '').strip()
        if not stripped:
            # Comment-only migration — record as applied without executing
            conn.autocommit = False
            try:
                cur.execute(
                    "insert into supabase_migrations.schema_migrations (version, name, statements, tags) "
                    "values (%s, %s, %s, %s)",
                    (version, version, sql[:5000], []))
                conn.commit()
                print(f"  APPLIED {version} (comment-only — no DDL to execute)")
                applied += 1
            except Exception as e:
                conn.rollback()
                print(f"  FAILED {version}: {e}")
                raise
            finally:
                conn.autocommit = True
            continue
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
