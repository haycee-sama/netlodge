#!/usr/bin/env python3
"""Phase 4.1 Part D — Inspect cancellation constraint + functions.

Per directive §4 (Remediation C): the Phase 4 log reported that a system-
initiated cancellation used the student's own student_id as cancelled_by
because the existing cancellation constraint requires a non-null actor.
This is not acceptable as a permanent audit model.

Required outcome:
  - Distinguish a human user from an automated system action.
  - Preserve existing cancellation constraints or replace them with a more
    accurate equivalent.
  - Do not attribute automated actions to a student/landlord/admin who did
    not perform them.
  - Do not invent a sentinel UUID without establishing that the identity is
    valid and protected.
  - If an existing system actor or audit convention is available, reuse it.
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/partD_cancellation_investigation.json"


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

    # 1. bookings_cancellation_consistent_check definition
    out["cancellation_check"] = q(cur, """
        select k.conname, pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings'
          and k.conname='bookings_cancellation_consistent_check'
    """)

    # 2. All CHECK constraints on bookings (full picture)
    out["bookings_checks"] = q(cur, """
        select k.conname, pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and k.contype='c'
        order by k.conname
    """)

    # 3. cancel_booking function body
    rows = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='cancel_booking'
    """)
    out["cancel_booking_body"] = rows[0]["body"] if rows else "NOT FOUND"

    # 4. cancel_booking signature + grants
    out["cancel_booking_meta"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='cancel_booking'
    """)

    # 5. Look for existing system-actor conventions in the schema:
    #    - audit_logs.actor_user_id (nullable? used for system actions?)
    #    - any "system_user" or "service_account" sentinel
    #    - profile with email like '%system%' or '%service%'
    out["audit_logs_actor_column"] = q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
               a.attnotnull as not_null
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='audit_logs'
          and a.attname in ('actor_user_id','actor_type','action','severity')
    """)
    out["audit_logs_columns"] = q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
               a.attnotnull as not_null
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='audit_logs'
          and a.attnum > 0 and not a.attisdropped
        order by a.attnum
    """)

    # 6. Look for any profile used as a "system" actor
    out["system_profiles"] = q(cur, """
        select id, email, first_name, last_name from public.profiles
        where email ilike '%system%' or email ilike '%service%'
           or first_name ilike '%system%' or first_name ilike '%service%'
           or email = 'system@netlodge.local' or email = 'noreply@netlodge.local'
        limit 10
    """)

    # 7. booking_status_history.changed_by — is it nullable?
    out["status_history_changed_by"] = q(cur, """
        select a.attname, a.attnotnull as not_null
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_status_history'
          and a.attname='changed_by'
    """)

    # 8. How many audit_logs entries already use null actor_user_id?
    out["audit_logs_null_actor_count"] = q(cur, """
        select count(*) as null_actor_count,
               count(*) filter (where action like 'hold.%' or action like 'booking.%') as hold_booking_count
        from public.audit_logs
        where actor_user_id is null
    """)

    # 9. Sample actions that have null actor_user_id (system actions)
    out["audit_logs_null_actor_actions"] = q(cur, """
        select action, count(*) as cnt
        from public.audit_logs
        where actor_user_id is null
        group by action
        order by cnt desc
        limit 20
    """)

    # 10. bookings.cancelled_by column definition
    out["cancelled_by_column"] = q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
               a.attnotnull as not_null
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and a.attname='cancelled_by'
    """)

    conn.close()
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 4.1 PART D — CANCELLATION ACTOR INVESTIGATION")
    print("=" * 72)
    print(f"\nbookings_cancellation_consistent_check:")
    for r in out["cancellation_check"]:
        print(f"  {r['def']}")
    print(f"\ncancel_booking signature: {out['cancel_booking_meta']}")
    print(f"\naudit_logs.actor_user_id nullable? {not out['audit_logs_actor_column'][0]['not_null'] if out['audit_logs_actor_column'] else 'N/A'}")
    print(f"\nbooking_status_history.changed_by nullable? {not out['status_history_changed_by'][0]['not_null'] if out['status_history_changed_by'] else 'N/A'}")
    print(f"\nbookings.cancelled_by column: {out['cancelled_by_column']}")
    print(f"\nSystem profiles found: {len(out['system_profiles'])}")
    for p in out["system_profiles"]:
        print(f"  {p}")
    print(f"\nAudit logs with null actor: {out['audit_logs_null_actor_count'][0]['null_actor_count']} (of which hold/booking: {out['audit_logs_null_actor_count'][0]['hold_booking_count']})")
    print(f"\nTop null-actor actions:")
    for r in out["audit_logs_null_actor_actions"]:
        print(f"  {r['cnt']:>4}  {r['action']}")


if __name__ == "__main__":
    main()
