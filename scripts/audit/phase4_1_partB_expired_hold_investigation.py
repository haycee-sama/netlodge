#!/usr/bin/env python3
"""Phase 4.1 Part B — Expired-hold remediation investigation.

Per directive §2 (Remediation A): inspect the actual behaviour of an
expired-but-not-yet-processed hold. Can it block a new booking?

The GiST exclusion constraint predicate is:
  WHERE (status_snapshot IN ('draft','pending_payment','payment_processing',
                              'confirmed','checked_in','occupied'))

If a pending_payment hold's hold_expires_at has passed but expire_hold
hasn't been called yet (delayed worker), status_snapshot is STILL
'pending_payment' — so the constraint STILL blocks new bookings. This
is the bug.

Directive §2 required outcome:
  1. An expired hold cannot prevent a legitimate new booking.
  2. Booking creation handles expired holds safely, even if the cleanup
     worker is delayed.
  3. Availability calculations correctly exclude expired holds.
  ...
  "Do not place now() or another volatile time-dependent expression in a
   partial-index or exclusion-constraint predicate."

So the fix CANNOT be "add AND hold_expires_at > now() to the predicate".
The fix must be transactional: create_booking must detect an expired-but-
unprocessed hold and either (a) expire it inline, or (b) treat it as
non-blocking for the overlap check.

This script PROVES the bug exists, then we design the fix.
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect
import psycopg2

OUT = "/home/z/my-project/download/phase4_1/partB_expired_hold_investigation.json"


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
    out = {"ident": ident, "captured_at": "2026-11-20", "investigation": {}}

    # 1. Show the exact exclusion constraint definition (predicate)
    rows = q(cur, """
        select pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_items'
          and k.conname='booking_items_no_overlap_active'
    """)
    out["investigation"]["exclusion_constraint_def"] = rows[0]["def"] if rows else "NOT FOUND"

    # 2. Show create_booking's overlap check SQL (the SELECT count)
    rows = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='create_booking'
    """)
    body = rows[0]["body"] if rows else ""
    # Extract the overlap-check portion
    out["investigation"]["create_booking_overlap_check"] = ""
    if "v_overlap_count" in body:
        start = body.find("select count(*) into v_overlap_count")
        end = body.find("if v_overlap_count > 0", start)
        if start > 0 and end > start:
            out["investigation"]["create_booking_overlap_check"] = body[start:end]

    # 3. Count current pending_payment holds whose hold_expires_at has passed
    # but status is still 'pending_payment' (the "stuck" state)
    rows = q(cur, """
        select count(*) as stuck_expired_holds
        from public.bookings
        where status = 'pending_payment'
          and hold_expires_at is not null
          and hold_expires_at <= now()
    """)
    out["investigation"]["stuck_expired_holds_count"] = rows[0]["stuck_expired_holds"]

    # 4. List any stuck holds (so we can clean them up if needed)
    rows = q(cur, """
        select id, status, check_in_date, check_out_date, hold_expires_at,
               now() - hold_expires_at as overdue_by
        from public.bookings
        where status = 'pending_payment'
          and hold_expires_at is not null
          and hold_expires_at <= now()
        order by hold_expires_at
        limit 10
    """)
    out["investigation"]["stuck_expired_holds"] = rows

    # 5. PROVE THE BUG: create a test hold, set its hold_expires_at to the past
    # (without calling expire_hold), then attempt to create a new booking
    # for the same unit+dates. If the new booking FAILS, the bug is confirmed.
    # We use a test scenario that we clean up afterwards.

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
        out["investigation"]["bug_proof"] = "SKIPPED — no available unit found"
    else:
        unit_id, property_id = unit_row[0], unit_row[1]
        # Pick a profile (any) as the "student" — we'll disable the trigger
        cur.execute("select id from public.profiles limit 1")
        student_id = cur.fetchone()[0]

        # Disable the student-verification trigger for the test
        cur.execute("ALTER TABLE public.bookings DISABLE TRIGGER bookings_verify_student_before_insert")
        conn.commit()

        # Create a test hold with hold_expires_at in the PAST
        test_booking_id = "11111111-1111-1111-1111-111111111111"
        test_ci = "2099-03-01"
        test_co = "2099-04-01"
        try:
            cur.execute("""
                insert into public.bookings (id, reference, student_id, property_id, status,
                    check_in_date, check_out_date, rental_period, hold_expires_at)
                values (%s, %s, %s, %s, 'pending_payment', %s, %s, 'annual', now() - interval '1 hour')
            """, (test_booking_id, 'TEST-EXPIRED-HOLD', student_id, property_id, test_ci, test_co))
            cur.execute("""
                insert into public.booking_items (booking_id, property_id, unit_id,
                    unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot,
                    check_in_date_snapshot, check_out_date_snapshot, status_snapshot)
                values (%s, %s, %s, 'TEST', 'single_room', 100000, %s, %s, 'pending_payment')
            """, (test_booking_id, property_id, unit_id, test_ci, test_co))
            conn.commit()
            out["investigation"]["test_hold_created"] = True
            out["investigation"]["test_hold_status_snapshot"] = "pending_payment"
            out["investigation"]["test_hold_hold_expires_at_in_past"] = True
        except Exception as e:
            conn.rollback()
            out["investigation"]["test_hold_creation_error"] = str(e)
            out["investigation"]["bug_proof"] = f"SKIPPED — could not create test hold: {e}"
            # Re-enable trigger before exit
            cur.execute("ALTER TABLE public.bookings ENABLE TRIGGER bookings_verify_student_before_insert")
            conn.commit()
            conn.close()
            with open(OUT, 'w') as f:
                json.dump(out, f, indent=2, default=str)
            print(json.dumps(out, indent=2, default=str))
            return

        # Now attempt to INSERT a new booking_item for the SAME unit + dates
        # This simulates create_booking's overlap check passing (because the
        # SELECT-count check excludes holds where hold_expires_at <= now())
        # but the GiST constraint STILL blocking (because status_snapshot is
        # still 'pending_payment').
        new_booking_id = "22222222-2222-2222-2222-222222222222"
        new_ci = "2099-03-15"  # overlaps with [2099-03-01, 2099-04-01)
        new_co = "2099-03-20"

        # First: does the create_booking overlap SELECT-count check exclude it?
        cur.execute("""
            select count(*) as overlap_count
            from public.bookings b
            join public.booking_items bi on bi.booking_id = b.id
            where bi.unit_id = %s
              and b.status in ('pending_payment','payment_processing','confirmed','checked_in','occupied')
              and not (b.status = 'pending_payment' and b.hold_expires_at is not null and b.hold_expires_at <= now())
              and b.check_in_date < %s
              and b.check_out_date > %s
        """, (unit_id, new_co, new_ci))
        overlap_count = cur.fetchone()[0]
        out["investigation"]["create_booking_overlap_check_count"] = overlap_count
        # If overlap_count == 0, the SELECT-count says "no conflict" (because
        # the expired hold is excluded). But the GiST constraint WILL still
        # block because status_snapshot is still 'pending_payment'.

        # Now attempt the actual INSERT (simulating create_booking's INSERT)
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
            out["investigation"]["new_booking_insert_result"] = "SUCCEEDED — BUG CONFIRMED: new booking was created despite the expired hold still being in the constraint. Wait, this means the constraint did NOT block... let me check."
            # Actually if it succeeded, that means the GiST did NOT block —
            # which would mean there's no bug. Let me check the actual behaviour.
        except psycopg2.errors.ExclusionViolation as e:
            conn.rollback()
            out["investigation"]["new_booking_insert_result"] = "FAILED with exclusion_violation"
            out["investigation"]["bug_confirmed"] = True
            out["investigation"]["bug_explanation"] = (
                "The create_booking overlap SELECT-count check returned 0 (because "
                "it excludes holds where hold_expires_at <= now()), but the GiST "
                "exclusion constraint STILL blocks the new booking because "
                "status_snapshot is still 'pending_payment'. The cleanup worker "
                "(expire_hold) has not yet transitioned the status to 'expired', "
                "so the constraint predicate still includes the expired hold. "
                "A new booking for the same unit+dates is REJECTED — the bug."
            )
        except Exception as e:
            conn.rollback()
            out["investigation"]["new_booking_insert_result"] = f"FAILED with other error: {type(e).__name__}: {e}"

        # If the new booking succeeded (no bug), check whether the GiST
        # actually blocked or not
        if "SUCCEEDED" in out["investigation"].get("new_booking_insert_result", ""):
            # Check if both rows actually exist
            cur.execute("""
                select count(*) from public.booking_items
                where unit_id = %s and status_snapshot = 'pending_payment'
            """, (unit_id,))
            count = cur.fetchone()[0]
            out["investigation"]["active_holds_after_test"] = count
            if count >= 2:
                out["investigation"]["bug_confirmed"] = False
                out["investigation"]["bug_explanation"] = (
                    "No bug detected: the new booking INSERT succeeded even with "
                    "the expired hold in place. This means the GiST constraint "
                    "DID NOT block — possibly because the date ranges don't "
                    "actually overlap, or the constraint is not behaving as expected."
                )
            else:
                out["investigation"]["bug_confirmed"] = "UNCLEAR"

        # Cleanup: delete test data + re-enable trigger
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
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 4.1 PART B — EXPIRED-HOLD INVESTIGATION")
    print("=" * 72)
    print(f"\nExclusion constraint definition:\n  {out['investigation']['exclusion_constraint_def']}")
    print(f"\nStuck expired holds (status=pending_payment, hold_expires_at<=now()): {out['investigation']['stuck_expired_holds_count']}")
    print(f"\ncreate_booking overlap check (SELECT count, excludes expired holds):\n  {out['investigation']['create_booking_overlap_check'][:500]}")
    print(f"\nTest scenario: created expired hold + attempted new booking for same unit+dates")
    print(f"  create_booking overlap SELECT-count: {out['investigation'].get('create_booking_overlap_check_count', 'N/A')}")
    print(f"  new booking INSERT result: {out['investigation'].get('new_booking_insert_result', 'N/A')}")
    print(f"  BUG CONFIRMED: {out['investigation'].get('bug_confirmed', 'N/A')}")
    if "bug_explanation" in out["investigation"]:
        print(f"\n  Explanation: {out['investigation']['bug_explanation']}")


if __name__ == "__main__":
    main()
