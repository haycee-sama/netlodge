#!/usr/bin/env python3
"""Phase 4.1 — Post-apply evidence capture."""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/post_apply_state.json"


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

    # 1. Phase 4.1 migrations in ledger
    out["phase4_1_ledger"] = q(cur, """
        select version, name from supabase_migrations.schema_migrations
        where version in ('0096_expired_hold_release_in_create_booking',
                          '0097_system_actor_cancellation')
        order by version
    """)

    # 2. expire_overlapping_holds_for_unit exists?
    out["expire_overlapping_holds_for_unit"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='expire_overlapping_holds_for_unit'
    """)

    # 3. cancel_booking_system exists?
    out["cancel_booking_system"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='cancel_booking_system'
    """)

    # 4. cancellation_actor_type enum exists?
    out["cancellation_actor_type_enum"] = q(cur, """
        select t.typname, e.enumlabel
        from pg_type t
        join pg_enum e on e.enumtypid=t.oid
        join pg_namespace n on n.oid=t.typnamespace
        where n.nspname='public' and t.typname='cancellation_actor_type'
        order by e.enumsortorder
    """)

    # 5. bookings.cancelled_by_type column exists?
    out["cancelled_by_type_column"] = q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
               a.attnotnull as not_null
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and a.attname='cancelled_by_type'
    """)

    # 6. New bookings_cancellation_consistent_check definition
    out["new_cancellation_check"] = q(cur, """
        select pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings'
          and k.conname='bookings_cancellation_consistent_check'
    """)

    # 7. Verify F-014 cancellation now has cancelled_by=NULL + type='system'
    out["f014_cancellation_corrected"] = q(cur, """
        select id, status, cancelled_by, cancelled_by_type, cancellation_reason
        from public.bookings
        where cancellation_reason LIKE '%Phase 4 F-014 remediation%'
    """)

    # 8. Distribution of cancelled_by_type across all cancelled bookings
    out["cancelled_by_type_distribution"] = q(cur, """
        select cancelled_by_type, count(*) as cnt
        from public.bookings
        where status = 'cancelled'
        group by cancelled_by_type
        order by cnt desc
    """)

    # 9. create_booking body now contains the expire_overlapping call?
    rows = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='create_booking'
    """)
    body = rows[0]["body"] if rows else ""
    out["create_booking_calls_expire_overlapping"] = "expire_overlapping_holds_for_unit" in body
    out["create_booking_records_expired_released"] = "expired_holds_released_inline" in body

    # 10. cancel_booking body now sets cancelled_by_type='user'?
    rows = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='cancel_booking'
    """)
    body = rows[0]["body"] if rows else ""
    out["cancel_booking_sets_user_type"] = "cancelled_by_type = 'user'" in body

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 4.1 POST-APPLY EVIDENCE")
    print("=" * 72)
    print(f"Phase 4.1 migrations in ledger: {len(out['phase4_1_ledger'])}/2")
    print(f"expire_overlapping_holds_for_unit exists: {len(out['expire_overlapping_holds_for_unit']) > 0}")
    print(f"cancel_booking_system exists: {len(out['cancel_booking_system']) > 0}")
    print(f"cancellation_actor_type enum: {[r['enumlabel'] for r in out['cancellation_actor_type_enum']]}")
    print(f"cancelled_by_type column exists: {len(out['cancelled_by_type_column']) > 0}")
    print(f"\nNew cancellation CHECK constraint:")
    for r in out["new_cancellation_check"]:
        print(f"  {r['def'][:300]}...")
    print(f"\nF-014 cancellation corrected:")
    for r in out["f014_cancellation_corrected"]:
        print(f"  booking_id={r['id']}")
        print(f"  status={r['status']} cancelled_by={r['cancelled_by']} type={r['cancelled_by_type']}")
        print(f"  reason={r['cancellation_reason'][:80]}")
    print(f"\ncancelled_by_type distribution:")
    for r in out["cancelled_by_type_distribution"]:
        print(f"  {r['cancelled_by_type']}: {r['cnt']}")
    print(f"\ncreate_booking calls expire_overlapping_holds_for_unit: {out['create_booking_calls_expire_overlapping']}")
    print(f"create_booking records expired_holds_released_inline: {out['create_booking_records_expired_released']}")
    print(f"cancel_booking sets cancelled_by_type='user': {out['cancel_booking_sets_user_type']}")
    conn.close()


if __name__ == "__main__":
    main()
