#!/usr/bin/env python3
"""Phase 4.1 — Clean up leftover test data from concurrency test runs."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect
import psycopg2
from psycopg2.extras import register_uuid
register_uuid()

TEST_STUDENT_PROFILES = [
    '62921777-c137-435a-89ef-8198d9de697d',
    'e15554f4-fb1d-42db-878e-1667f7785846',
]


def main():
    conn = db_connect.connect()
    cur = conn.cursor()
    cur.execute("SET ROLE service_role")

    # Show leftovers
    cur.execute("""
        select id, reference, student_id, check_in_date, status
        from public.bookings
        where check_in_date >= '2099-01-01'
           or student_id = ANY(%s::uuid[])
        order by created_at desc limit 30
    """, (TEST_STUDENT_PROFILES,))
    leftovers = cur.fetchall()
    print(f"Leftover test bookings: {len(leftovers)}")
    for r in leftovers:
        print(f"  {r[0]} ref={r[1]} student={r[2]} ci={r[3]} status={r[4]}")

    # Clean up cascade: booking_items -> booking_cost_breakdowns ->
    # booking_status_history -> booking_cancellations -> booking_idempotency_keys
    # -> bookings -> audit_logs
    cur.execute("""
        delete from public.booking_items
        where booking_id in (
            select id from public.bookings
            where check_in_date >= '2099-01-01' or student_id = ANY(%s::uuid[])
        )
    """, (TEST_STUDENT_PROFILES,))
    cur.execute("""
        delete from public.booking_cost_breakdowns
        where booking_id in (
            select id from public.bookings
            where check_in_date >= '2099-01-01' or student_id = ANY(%s::uuid[])
        )
    """, (TEST_STUDENT_PROFILES,))
    cur.execute("""
        delete from public.booking_status_history
        where booking_id in (
            select id from public.bookings
            where check_in_date >= '2099-01-01' or student_id = ANY(%s::uuid[])
        )
    """, (TEST_STUDENT_PROFILES,))
    cur.execute("""
        delete from public.booking_cancellations
        where booking_id in (
            select id from public.bookings
            where check_in_date >= '2099-01-01' or student_id = ANY(%s::uuid[])
        )
    """, (TEST_STUDENT_PROFILES,))
    cur.execute("""
        delete from public.booking_idempotency_keys
        where user_id = ANY(%s::uuid[])
    """, (TEST_STUDENT_PROFILES,))
    cur.execute("""
        delete from public.bookings
        where check_in_date >= '2099-01-01' or student_id = ANY(%s::uuid[])
    """, (TEST_STUDENT_PROFILES,))
    # NOTE: audit_logs is append-only (immutable via prevent_delete trigger).
    # Test audit entries remain as historical records — they do not affect
    # functionality and are clearly identifiable as test artifacts by their
    # actor_user_id. We do NOT delete them (would violate the immutability
    # constraint, which is the correct behaviour we want to preserve).

    # Restore verification_status to original (not_submitted)
    cur.execute("""
        update public.student_profiles
        set verification_status = 'not_submitted', verified_at = null
        where user_id = ANY(%s::uuid[])
    """, (TEST_STUDENT_PROFILES,))

    conn.commit()

    # Verify
    cur.execute("select count(*) from public.bookings where check_in_date >= '2099-01-01'")
    print(f"\nLeftover 2099+ bookings after cleanup: {cur.fetchone()[0]}")
    cur.execute("""
        select user_id, verification_status from public.student_profiles
        where user_id = ANY(%s::uuid[])
    """, (TEST_STUDENT_PROFILES,))
    print("Test student verification_status restored:")
    for r in cur.fetchall():
        print(f"  {r[0]}: {r[1]}")
    conn.close()
    print("Cleanup complete.")


if __name__ == "__main__":
    main()
