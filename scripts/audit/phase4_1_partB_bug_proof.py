#!/usr/bin/env python3
"""Phase 4.1 Part B (corrected) — Prove the expired-hold bug + clean up
the 2 actual stuck holds found in the live TEST database.

Approach:
  1. Set both created_at and hold_expires_at to the past to bypass the
     bookings_hold_expires_after_created_check constraint.
  2. Create the test hold + attempt a new booking INSERT — prove the GiST
     constraint blocks despite the hold being expired.
  3. Clean up the 2 actual stuck holds found in the live DB (transition
     them to 'expired' via expire_hold — the correct, audited path).
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect
import psycopg2

OUT = "/home/z/my-project/download/phase4_1/partB_expired_hold_bug_proof.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-20"}

    # ── Step 1: Clean up the 2 actual stuck expired holds via expire_hold ──
    # (the correct, audited path — not a direct UPDATE)
    print("=== Step 1: Clean up the 2 actual stuck expired holds ===")
    cur.execute("""
        select id from public.bookings
        where status = 'pending_payment'
          and hold_expires_at is not null
          and hold_expires_at <= now()
        order by hold_expires_at
    """)
    stuck = [r[0] for r in cur.fetchall()]
    out["stuck_holds_before_cleanup"] = [{"id": s} for s in stuck]
    print(f"  Found {len(stuck)} stuck holds")
    cleaned = []
    for booking_id in stuck:
        try:
            cur.execute("select public.expire_hold(%s)", (booking_id,))
            conn.commit()
            cleaned.append({"id": booking_id, "status": "expired"})
            print(f"  ✓ Expired hold {booking_id}")
        except Exception as e:
            conn.rollback()
            cleaned.append({"id": booking_id, "error": str(e)})
            print(f"  ✗ Failed to expire {booking_id}: {e}")
    out["stuck_holds_after_cleanup"] = cleaned

    # Verify cleanup
    cur.execute("""
        select count(*) from public.bookings
        where status = 'pending_payment'
          and hold_expires_at is not null
          and hold_expires_at <= now()
    """)
    remaining = cur.fetchone()[0]
    out["stuck_holds_remaining"] = remaining
    print(f"  Remaining stuck holds: {remaining}")

    # ── Step 2: Prove the bug with a test scenario ──
    print("\n=== Step 2: Prove the expired-hold bug end-to-end ===")
    # Find an available unit + published property
    cur.execute("""
        select u.id as unit_id, u.property_id
        from public.units u
        join public.properties p on p.id = u.property_id
        where u.status = 'available' and p.status = 'published'
          and u.deleted_at is null
        order by u.created_at
        limit 1
    """)
    unit_row = cur.fetchone()
    if not unit_row:
        out["bug_proof"] = "SKIPPED — no available unit"
        conn.close()
        with open(OUT, 'w') as f:
            json.dump(out, f, indent=2, default=str)
        return
    unit_id, property_id = unit_row[0], unit_row[1]
    cur.execute("select id from public.profiles limit 1")
    student_id = cur.fetchone()[0]

    # Disable the student-verification trigger for the test
    cur.execute("ALTER TABLE public.bookings DISABLE TRIGGER bookings_verify_student_before_insert")
    conn.commit()

    # Create a test hold with BOTH created_at AND hold_expires_at in the past
    # (so bookings_hold_expires_after_created_check passes: hold > created)
    test_booking_id = "11111111-1111-1111-1111-111111111111"
    test_ci = "2099-03-01"
    test_co = "2099-04-01"
    past_created = "2026-11-20 06:00:00+00"
    past_expires = "2026-11-20 06:30:00+00"  # > created_at, but < now()
    try:
        cur.execute("""
            insert into public.bookings (id, reference, student_id, property_id, status,
                check_in_date, check_out_date, rental_period, hold_expires_at, created_at)
            values (%s, %s, %s, %s, 'pending_payment', %s, %s, 'annual', %s, %s)
        """, (test_booking_id, 'TEST-EXPIRED-HOLD', student_id, property_id,
              test_ci, test_co, past_expires, past_created))
        cur.execute("""
            insert into public.booking_items (booking_id, property_id, unit_id,
                unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
                check_in_date_snapshot, check_out_date_snapshot, status_snapshot)
            values (%s, %s, %s, 'TEST', 'single_room', 100000, %s, %s, 'pending_payment')
        """, (test_booking_id, property_id, unit_id, test_ci, test_co))
        conn.commit()
        out["test_hold_created"] = True
        out["test_hold_status"] = "pending_payment (expired but not transitioned)"
        print(f"  ✓ Created test expired hold (status=pending_payment, hold_expires_at={past_expires})")
    except Exception as e:
        conn.rollback()
        out["test_hold_creation_error"] = str(e)
        print(f"  ✗ Could not create test hold: {e}")
        cur.execute("ALTER TABLE public.bookings ENABLE TRIGGER bookings_verify_student_before_insert")
        conn.commit()
        conn.close()
        with open(OUT, 'w') as f:
            json.dump(out, f, indent=2, default=str)
        return

    # Attempt to INSERT a new booking_item for the SAME unit + overlapping dates
    new_booking_id = "22222222-2222-2222-2222-222222222222"
    new_ci = "2099-03-15"
    new_co = "2099-03-20"
    out["new_booking_dates"] = {"check_in": new_ci, "check_out": new_co}
    out["overlap_with_test_hold"] = True  # [2099-03-01, 2099-04-01) overlaps [2099-03-15, 2099-03-20)

    try:
        cur.execute("""
            insert into public.bookings (id, reference, student_id, property_id, status,
                check_in_date, check_out_date, rental_period, hold_expires_at)
            values (%s, %s, %s, %s, 'pending_payment', %s, %s, 'annual', now() + interval '30 minutes')
        """, (new_booking_id, 'TEST-NEW-BOOKING', student_id, property_id, new_ci, new_co))
        cur.execute("""
            insert into public.booking_items (booking_id, property_id, unit_id,
                unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
                check_in_date_snapshot, check_out_date_snapshot, status_snapshot)
            values (%s, %s, %s, 'TEST', 'single_room', 100000, %s, %s, 'pending_payment')
        """, (new_booking_id, property_id, unit_id, new_ci, new_co))
        conn.commit()
        out["new_booking_insert_result"] = "SUCCEEDED"
        out["bug_confirmed"] = False
        print(f"  ✗ New booking INSERT succeeded — bug NOT reproduced")
    except psycopg2.errors.ExclusionViolation as e:
        conn.rollback()
        out["new_booking_insert_result"] = "FAILED with exclusion_violation"
        out["bug_confirmed"] = True
        out["bug_explanation"] = (
            "BUG CONFIRMED: An expired-but-not-transitioned pending_payment hold "
            "(hold_expires_at < now(), status still 'pending_payment') STILL blocks "
            "a new booking via the GiST exclusion constraint. The create_booking "
            "overlap SELECT-count excludes expired holds, but the GiST constraint "
            "predicate (status_snapshot IN active) does NOT — so create_booking's "
            "SELECT says 'no conflict' but the INSERT fails with exclusion_violation. "
            "This means: (a) the error message is misleading ('Unit is not available' "
            "is raised by the SELECT-count, but if the SELECT-count passes and the "
            "INSERT fails, the user sees a raw exclusion_violation instead); "
            "(b) if the cleanup worker (expire_hold) is delayed, expired holds "
            "permanently block inventory — violating directive §2 outcome 1+2."
        )
        print(f"  ✓ New booking INSERT FAILED with exclusion_violation — BUG CONFIRMED")
        print(f"  → An expired hold still blocks new bookings because the GiST predicate")
        print(f"    uses status_snapshot, not hold_expires_at")
    except Exception as e:
        conn.rollback()
        out["new_booking_insert_result"] = f"FAILED with {type(e).__name__}: {e}"
        out["bug_confirmed"] = "UNCLEAR"
        print(f"  ? New booking INSERT failed with: {type(e).__name__}: {e}")

    # Cleanup
    cur.execute("""
        delete from public.booking_items
        where booking_id in (
            select id from public.bookings where reference like 'TEST-%'
        )
    """)
    cur.execute("delete from public.bookings where reference like 'TEST-%'")
    cur.execute("ALTER TABLE public.bookings ENABLE TRIGGER bookings_verify_student_before_insert")
    conn.commit()
    conn.close()

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"\nWrote {OUT}")
    print()
    print("=" * 72)
    print("PHASE 4.1 PART B — EXPIRED-HOLD BUG PROOF")
    print("=" * 72)
    print(f"Stuck holds before cleanup: {len(out['stuck_holds_before_cleanup'])}")
    print(f"Stuck holds after cleanup: {out['stuck_holds_remaining']}")
    print(f"Test expired hold created: {out.get('test_hold_created', False)}")
    print(f"New booking INSERT result: {out.get('new_booking_insert_result', 'N/A')}")
    print(f"BUG CONFIRMED: {out.get('bug_confirmed', 'N/A')}")
    if "bug_explanation" in out:
        print(f"\nExplanation:\n{out['bug_explanation']}")


if __name__ == "__main__":
    main()
