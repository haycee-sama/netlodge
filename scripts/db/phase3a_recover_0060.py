#!/usr/bin/env python3
"""Phase 3a (recovery): Back-fill 0060.

Migration 0060_technical_debt_closure was misclassified as APPLY-AS-IS in
Phase 1 because the classifier missed `alter publication ... add table`
statements (PostgreSQL has no IF NOT EXISTS for publication membership).

On closer inspection, ALL of 0060's effects are already in the DB:
  - All 8 RPCs (calculate_booking_cost, mark_message_delivered, etc.) exist
  - role support_supervisor exists
  - Both publication members (messages, conversations) are in supabase_realtime

So 0060 is a true BACK-FILL — mark it as applied in the ledger without
re-running the SQL. Re-running would fail on the duplicate publication adds.
"""
import sys, os, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/main"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FNAME = "0060_technical_debt_closure.sql"


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")

    cur = conn.cursor()
    version = os.path.splitext(FNAME)[0]

    # Defensive: skip if already in ledger.
    cur.execute(
        "select 1 from supabase_migrations.schema_migrations where version=%s",
        (version,))
    if cur.fetchone():
        print(f"SKIP {version} (already in ledger)")
        conn.close()
        return

    # Verify all expected effects are present before back-filling.
    expected_fns = ['calculate_booking_cost', 'mark_message_delivered',
                    'mark_message_read', 'create_agent_conversation',
                    'approve_verification_case_atomic',
                    'get_property_review_aggregate', 'edit_review',
                    'scan_risk_indicators']
    print(f"\nVerifying all {len(expected_fns)} RPCs + role + publication members exist...")
    all_present = True
    for fn in expected_fns:
        cur.execute(
            "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
            "where p.proname=%s and n.nspname='public'", (fn,))
        exists = cur.fetchone() is not None
        marker = 'OK' if exists else 'MISSING'
        print(f"  function {fn:<40} {marker}")
        if not exists:
            all_present = False

    cur.execute("select 1 from public.roles where name='support_supervisor'")
    role_ok = cur.fetchone() is not None
    print(f"  role support_supervisor                  {'OK' if role_ok else 'MISSING'}")
    if not role_ok:
        all_present = False

    cur.execute("""select count(*) from pg_publication_tables
                   where pubname='supabase_realtime' and tablename in ('messages','conversations')""")
    pub_count = cur.fetchone()[0]
    pub_ok = (pub_count == 2)
    print(f"  publication members (messages+conversations)  {'OK' if pub_ok else 'MISSING'} (count={pub_count})")
    if not pub_ok:
        all_present = False

    if not all_present:
        print("\n*** ABORT: 0060's effects are not fully present — back-fill would hide a real gap.")
        conn.close()
        sys.exit(1)

    # All effects present → safe to back-fill.
    result = subprocess.run(
        ["git", "show", f"{BRANCH}:supabase/migrations/{FNAME}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        raise SystemExit(f"git show failed: {result.stderr}")
    sql = result.stdout

    conn.autocommit = False
    try:
        cur.execute(
            "insert into supabase_migrations.schema_migrations "
            "(version, name, statements, tags) values (%s, %s, %s, %s)",
            (version, version, sql[:5000], ['backfill', 'phase3a-recovery']))
        conn.commit()
        print(f"\nBACKFILLED {version} (ledger row inserted, SQL not re-run)")
    except Exception as e:
        conn.rollback()
        print(f"FAILED {version}: {e}")
        raise
    finally:
        conn.autocommit = True

    conn.close()


if __name__ == "__main__":
    main()
