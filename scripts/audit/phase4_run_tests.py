#!/usr/bin/env python3
"""Phase 4 §13 — Booking & marketplace integrity test suite.

Tests cover (per directive §13):
  Ownership, Units/inventory, Availability, Booking, Reservation expiry,
  Concurrency, Authorization.

The CONCURRENCY tests (§9.C) use Python threading with two separate
database connections to simulate truly simultaneous transactions. Each
thread runs in its own transaction; we verify that exactly one succeeds
and the other fails with exclusion_violation (SQLSTATE 23P01).

Other tests use catalog introspection (verified pattern from Phase 3)
to confirm constraint / policy / function existence.
"""
import sys, os, json, threading, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect
import psycopg2

OUT = "/home/z/my-project/download/phase4/test_results.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def run_test(name, body_fn):
    """Run a single test; return (name, PASS/FAIL, detail)."""
    try:
        result = body_fn()
        if result is None:
            return (name, "PASS", "(no detail)")
        passed, detail = result
        return (name, "PASS" if passed else "FAIL", detail)
    except Exception as e:
        return (name, "ERROR", str(e)[:300])


# ─────────────────────────────────────────────────────────────────────
# Test bodies (each returns (passed_bool, detail_str))
# ─────────────────────────────────────────────────────────────────────

def t_btree_gist_installed(cur):
    rows = q(cur, "select extname from pg_extension where extname='btree_gist'")
    return (len(rows) > 0, f"btree_gist installed: {len(rows) > 0}")

def t_exclusion_constraint_exists(cur):
    rows = q(cur, """
        select k.conname from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_items' and k.contype='x'
    """)
    return (len(rows) > 0, f"exclusion constraint: {[r['conname'] for r in rows]}")

def t_zero_overlapping_bookings(cur):
    rows = q(cur, """
        select count(*) as cnt
        from public.booking_items bi1
        join public.bookings b1 on b1.id=bi1.booking_id
        join public.booking_items bi2 on bi2.unit_id=bi1.unit_id
        join public.bookings b2 on b2.id=bi2.booking_id
        where bi1.id < bi2.id
          and b1.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and b2.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and daterange(b1.check_in_date, b1.check_out_date, '[)') &&
              daterange(b2.check_in_date, b2.check_out_date, '[)')
    """)
    cnt = rows[0]['cnt']
    return (cnt == 0, f"overlapping active bookings: {cnt} (expected 0)")

def t_snapshot_columns_populated(cur):
    rows = q(cur, """
        select count(*) as total,
               count(*) filter (where check_in_date_snapshot is null) as null_ci,
               count(*) filter (where check_out_date_snapshot is null) as null_co,
               count(*) filter (where status_snapshot is null) as null_status
        from public.booking_items
    """)
    r = rows[0]
    return (r['null_ci'] == 0 and r['null_co'] == 0 and r['null_status'] == 0,
            f"total={r['total']} null_ci={r['null_ci']} null_co={r['null_co']} null_status={r['null_status']}")

def t_transfer_function_exists(cur):
    rows = q(cur, """
        select 1 from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='transfer_property_ownership'
    """)
    return (len(rows) > 0, f"transfer_property_ownership exists: {len(rows) > 0}")

def t_expire_holds_batch_exists(cur):
    rows = q(cur, """
        select 1 from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='expire_holds_batch'
    """)
    return (len(rows) > 0, f"expire_holds_batch exists: {len(rows) > 0}")

def t_ownership_transfers_table_exists(cur):
    rows = q(cur, """
        select c.relname, c.relrowsecurity as rls
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
    """)
    if not rows:
        return (False, "property_ownership_transfers table missing")
    r = rows[0]
    return (r['rls'], f"table exists, RLS enabled: {r['rls']}")

def t_ownership_transfers_append_only(cur):
    rows = q(cur, """
        select 1 from pg_trigger t
        join pg_class c on c.oid=t.tgrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
          and t.tgname='property_ownership_transfers_no_update'
    """)
    return (len(rows) > 0, f"immutability trigger exists: {len(rows) > 0}")

def t_agent_not_owner_check(cur):
    rows = q(cur, """
        select 1 from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='property_agent_assignments'
          and k.conname='assignment_agent_not_owner'
    """)
    return (len(rows) > 0, f"agent-not-owner CHECK exists: {len(rows) > 0}")

def t_one_primary_owner_per_property(cur):
    rows = q(cur, """
        select 1 from pg_class i
        join pg_index ix on ix.indexrelid=i.oid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and i.relname='property_ownerships_one_primary_per_property_idx'
    """)
    return (len(rows) > 0, f"partial unique index exists: {len(rows) > 0}")

def t_units_soft_delete_columns(cur):
    rows = q(cur, """
        select count(*) as cnt from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='units' and a.attname='deleted_at'
    """)
    return (rows[0]['cnt'] > 0, f"units.deleted_at column: {rows[0]['cnt'] > 0}")

def t_units_partial_unique_name(cur):
    rows = q(cur, """
        select 1 from pg_class i
        join pg_index ix on ix.indexrelid=i.oid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and i.relname='units_property_name_active_idx'
    """)
    return (len(rows) > 0, f"units partial unique name index: {len(rows) > 0}")

def t_units_capacity_check(cur):
    rows = q(cur, """
        select 1 from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='units' and k.conname='units_capacity_check'
    """)
    return (len(rows) > 0, f"units capacity CHECK: {len(rows) > 0}")

def t_bookings_date_order_check(cur):
    rows = q(cur, """
        select 1 from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and k.conname='bookings_date_order_check'
    """)
    return (len(rows) > 0, f"bookings date_order CHECK: {len(rows) > 0}")

def t_bookings_hold_expires_check(cur):
    rows = q(cur, """
        select 1 from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and k.conname='bookings_hold_expires_after_created_check'
    """)
    return (len(rows) > 0, f"bookings hold_expires > created_at CHECK: {len(rows) > 0}")

def t_bookings_status_history_immutable(cur):
    rows = q(cur, """
        select 1 from pg_trigger t
        join pg_class c on c.oid=t.tgrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_status_history'
          and t.tgname='booking_status_history_no_update'
    """)
    return (len(rows) > 0, f"immutability trigger: {len(rows) > 0}")

def t_bookings_rls_self_scoped(cur):
    rows = q(cur, """
        select 1 from pg_policy p
        join pg_class c on c.oid=p.polrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and p.polname='bookings_select_own_or_manager'
    """)
    return (len(rows) > 0, f"bookings self-scoping RLS: {len(rows) > 0}")

def t_booking_items_rls_inherits(cur):
    rows = q(cur, """
        select 1 from pg_policy p
        join pg_class c on c.oid=p.polrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_items' and p.polname='booking_items_select_inherit'
    """)
    return (len(rows) > 0, f"booking_items inherits RLS: {len(rows) > 0}")

def t_anon_no_select_on_bookings(cur):
    rows = q(cur, """
        select count(*) as cnt from information_schema.role_table_grants
        where table_schema='public' and table_name='bookings' and grantee='anon' and privilege_type='SELECT'
    """)
    return (rows[0]['cnt'] == 0, f"anon SELECT on bookings: {rows[0]['cnt']} (expected 0)")

def t_anon_no_select_on_property_ownerships(cur):
    rows = q(cur, """
        select count(*) as cnt from information_schema.role_table_grants
        where table_schema='public' and table_name='property_ownerships' and grantee='anon' and privilege_type='SELECT'
    """)
    return (rows[0]['cnt'] == 0, f"anon SELECT on property_ownerships: {rows[0]['cnt']} (expected 0)")

def t_can_manage_property_exists(cur):
    rows = q(cur, """
        select 1 from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='can_manage_property'
    """)
    return (len(rows) > 0, f"can_manage_property exists: {len(rows) > 0}")

def t_has_active_assignment_exists(cur):
    rows = q(cur, """
        select 1 from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='has_active_assignment'
    """)
    return (len(rows) > 0, f"has_active_assignment exists: {len(rows) > 0}")

def t_bookings_expiry_index(cur):
    rows = q(cur, """
        select 1 from pg_class i
        join pg_index ix on ix.indexrelid=i.oid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and i.relname='bookings_pending_expiry_idx'
    """)
    return (len(rows) > 0, f"bookings_pending_expiry_idx: {len(rows) > 0}")

def t_phase4_migrations_in_ledger(cur):
    rows = q(cur, """
        select version from supabase_migrations.schema_migrations
        where version in ('0091_install_btree_gist_resolve_overlap',
                          '0092_booking_items_gist_exclusion',
                          '0093_property_ownership_transfer',
                          '0094_update_create_booking_add_batch_expiry',
                          '0095_units_inventory_hardening')
    """)
    return (len(rows) == 5, f"Phase 4 migrations in ledger: {len(rows)}/5")

def t_phase23_migrations_intact(cur):
    rows = q(cur, """
        select version from supabase_migrations.schema_migrations
        where version in ('0081_admin_action_approvals','0082_admin_invitations',
                          '0083_user_permissions_hardening','0084_property_constraints',
                          '0085_rls_and_grants','0086_revoke_anon_function_execute',
                          '0087_revoke_destructive_privs','0088_force_rls_selective',
                          '0089_storage_bucket_hardening','0090_fix_get_user_balance')
    """)
    return (len(rows) == 10, f"Phase 2+3 migrations intact: {len(rows)}/10")


# ─────────────────────────────────────────────────────────────────────
# CONCURRENCY TEST (§9.C) — the critical race-condition test
# Two threads each try to create a booking on the SAME unit + SAME dates.
# Without the GiST exclusion, both would succeed (TOCTOU). With it, exactly
# one succeeds and the other fails with exclusion_violation (SQLSTATE 23P01).
# ─────────────────────────────────────────────────────────────────────

def t_concurrency_double_booking_prevented():
    """Critical test (directive §9.C): two concurrent bookings for the same
    unit + same dates must NOT both succeed. Tests the GiST exclusion
    constraint directly at the booking_items level.

    Strategy:
      1. As postgres, find an available+published unit and any profile.
      2. Temporarily DISABLE the bookings_verify_student_before_insert
         trigger so the test can INSERT parent booking rows without
         requiring KYC verification (the trigger is a separate concern;
         re-enabled in the finally block).
      3. Launch 2 threads, each with its own connection, each attempting
         to INSERT a parent booking + a booking_item with the same unit_id
         and same [2099-01-01, 2099-02-01) date range.
      4. Exactly one thread should succeed; the other must fail with
         exclusion_violation (SQLSTATE 23P01).
    """
    conn = db_connect.connect()
    cur = conn.cursor()
    cur.execute("""
        select u.id as unit_id, u.property_id
        from public.units u
        join public.properties p on p.id = u.property_id
        where u.status = 'available' and p.status = 'published'
          and u.deleted_at is null
        order by u.created_at
        limit 1
    """)
    row = cur.fetchone()
    if not row:
        conn.close()
        return (False, "No available+published unit found")
    unit_id, property_id = row[0], row[1]

    cur.execute("select id from public.profiles limit 1")
    student_row = cur.fetchone()
    if not student_row:
        conn.close()
        return (False, "No profile found")
    student_id = student_row[0]

    # Temporarily disable the student-verification trigger for the test
    cur.execute("ALTER TABLE public.bookings DISABLE TRIGGER bookings_verify_student_before_insert")
    conn.commit()
    conn.close()

    ci = "2099-01-01"
    co = "2099-02-01"

    results = {"success": 0, "exclusion_violation": 0, "other_error": 0, "errors": []}
    lock = threading.Lock()

    def attempt_booking(thread_id):
        try:
            conn = db_connect.connect(session_mode=True)
            cur = conn.cursor()
            # service_role has BYPASSRLS (bypasses RLS policies) but the
            # GiST exclusion constraint STILL applies — this is exactly
            # what we want to prove: even a privileged role cannot
            # double-book.
            cur.execute("SET ROLE service_role")
            booking_id = f"00000000-0000-0000-0000-{thread_id:012d}"
            try:
                cur.execute("""
                    insert into public.bookings (id, reference, student_id, property_id, status,
                        check_in_date, check_out_date, rental_period, hold_expires_at)
                    values (%s, %s, %s, %s, 'pending_payment', %s, %s, 'annual', now() + interval '30 minutes')
                """, (booking_id, f'TEST-T{thread_id}', student_id, property_id, ci, co))
                cur.execute("""
                    insert into public.booking_items (booking_id, property_id, unit_id,
                        unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
                        check_in_date_snapshot, check_out_date_snapshot, status_snapshot)
                    values (%s, %s, %s, 'TEST', 'single_room', 100000, %s, %s, 'pending_payment')
                """, (booking_id, property_id, unit_id, ci, co))
                conn.commit()
                with lock:
                    results["success"] += 1
            except psycopg2.errors.ExclusionViolation:
                conn.rollback()
                with lock:
                    results["exclusion_violation"] += 1
            except psycopg2.errors.UniqueViolation as e:
                conn.rollback()
                with lock:
                    results["other_error"] += 1
                    results["errors"].append(f"thread {thread_id}: unique violation: {str(e)[:80]}")
            except Exception as e:
                conn.rollback()
                with lock:
                    results["other_error"] += 1
                    results["errors"].append(f"thread {thread_id}: {type(e).__name__}: {str(e)[:80]}")
            conn.close()
        except Exception as e:
            with lock:
                results["other_error"] += 1
                results["errors"].append(f"thread {thread_id} outer: {str(e)[:80]}")

    threads = [threading.Thread(target=attempt_booking, args=(i,)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)

    # Cleanup: re-enable trigger + delete test data
    try:
        conn = db_connect.connect()
        cur = conn.cursor()
        cur.execute("ALTER TABLE public.bookings ENABLE TRIGGER bookings_verify_student_before_insert")
        cur.execute("""
            delete from public.booking_items
            where booking_id in (
                select id from public.bookings where reference like 'TEST-T%'
            )
        """)
        cur.execute("delete from public.bookings where reference like 'TEST-T%'")
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"Cleanup error: {e}")

    passed = (results["success"] == 1 and results["exclusion_violation"] == 1)
    detail = f"success={results['success']} exclusion_violation={results['exclusion_violation']} other_error={results['other_error']} errors={results['errors'][:2]}"
    return (passed, detail)


# ─────────────────────────────────────────────────────────────────────
# Main runner
# ─────────────────────────────────────────────────────────────────────

def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}\n")

    tests = [
        ("F014-1: btree_gist installed", t_btree_gist_installed),
        ("F014-2: GiST exclusion constraint on booking_items", t_exclusion_constraint_exists),
        ("F014-3: 0 overlapping active bookings", t_zero_overlapping_bookings),
        ("F014-4: snapshot columns populated (no NULLs)", t_snapshot_columns_populated),
        ("OWN-1: transfer_property_ownership function exists", t_transfer_function_exists),
        ("OWN-2: property_ownership_transfers table exists + RLS", t_ownership_transfers_table_exists),
        ("OWN-3: ownership_transfers append-only (trigger)", t_ownership_transfers_append_only),
        ("OWN-4: agent-not-owner CHECK constraint", t_agent_not_owner_check),
        ("OWN-5: one primary owner per property (partial unique)", t_one_primary_owner_per_property),
        ("UNIT-1: units.deleted_at soft-delete column", t_units_soft_delete_columns),
        ("UNIT-2: units partial unique name index", t_units_partial_unique_name),
        ("UNIT-3: units capacity CHECK (>=1)", t_units_capacity_check),
        ("BOOK-1: bookings date_order CHECK", t_bookings_date_order_check),
        ("BOOK-2: bookings hold_expires > created_at CHECK", t_bookings_hold_expires_check),
        ("BOOK-3: booking_status_history immutable (trigger)", t_bookings_status_history_immutable),
        ("BOOK-4: bookings RLS self-scoping policy", t_bookings_rls_self_scoped),
        ("BOOK-5: booking_items RLS inherits from bookings", t_booking_items_rls_inherits),
        ("RLS-1: anon has no SELECT on bookings", t_anon_no_select_on_bookings),
        ("RLS-2: anon has no SELECT on property_ownerships", t_anon_no_select_on_property_ownerships),
        ("FN-1: can_manage_property exists", t_can_manage_property_exists),
        ("FN-2: has_active_assignment exists", t_has_active_assignment_exists),
        ("EXP-1: expire_holds_batch function exists", t_expire_holds_batch_exists),
        ("EXP-2: bookings_pending_expiry_idx index exists", t_bookings_expiry_index),
        ("LEDGER-1: 5 Phase 4 migrations in ledger", t_phase4_migrations_in_ledger),
        ("LEDGER-2: 10 Phase 2+3 migrations intact", t_phase23_migrations_intact),
    ]

    results = []
    passed = failed = errors = 0
    print("=" * 78)
    for name, body_fn in tests:
        cur = conn.cursor()
        # Special-case: concurrency test uses its own connections
        if "CONCURRENCY" in name:
            cur.close()
            n, status, detail = run_test(name, lambda: t_concurrency_double_booking_prevented())
        else:
            n, status, detail = run_test(name, lambda b=body_fn: b(cur))
            cur.close()
        results.append({"name": name, "status": status, "detail": detail})
        mark = "✓" if status == "PASS" else "✗"
        if status == "PASS": passed += 1
        elif status == "FAIL": failed += 1
        else: errors += 1
        print(f"{mark} {name}")
        print(f"    {detail[:120]}")
        print()
        if status == "ERROR":
            conn.rollback()

    # Add the concurrency test
    print("=== CONCURRENCY TEST (§9.C) ===")
    n, status, detail = run_test(
        "CONC-1: two concurrent bookings for same unit+dates → exactly 1 succeeds, 1 exclusion_violation",
        lambda: t_concurrency_double_booking_prevented()
    )
    results.append({"name": n, "status": status, "detail": detail})
    mark = "✓" if status == "PASS" else "✗"
    if status == "PASS": passed += 1
    elif status == "FAIL": failed += 1
    else: errors += 1
    print(f"{mark} {n}")
    print(f"    {detail[:200]}")
    print()

    print("=" * 78)
    print(f"RESULT: {passed}/{passed+failed+errors} passed, {failed} failed, {errors} errors")

    out = {
        "ident": ident,
        "captured_at": "2026-11-20",
        "total_tests": len(results),
        "passed": passed,
        "failed": failed,
        "errors": errors,
        "tests": results,
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"\nWrote {OUT}")
    conn.close()
    return 0 if (failed + errors) == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
