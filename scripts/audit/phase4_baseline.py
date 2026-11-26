#!/usr/bin/env python3
"""Phase 4 §3 — Baseline audit of marketplace & booking schema.

Inspects the actual TEST database (not prior reports) for:
  - properties, property_ownerships, property_agent_assignments
  - units, unit_facilities, unit_images
  - bookings, booking_items, booking_status_history, booking_cancellations,
    booking_checkins, booking_checkouts, booking_cost_breakdowns,
    booking_financial_allocations, booking_idempotency_keys
  - payment_attempts (booking-linked)
  - booking status enums
  - reservation expiry fields (expires_at, expired_at, hold_expires_at)
  - existing triggers/functions on bookings
  - existing indexes, FKs, unique constraints, EXCLUSION constraints
  - F-014 status (btree_gist + exclusion constraints)
  - RLS policies on booking-related tables

Output: /home/z/my-project/download/phase4/baseline_audit.json
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4/baseline_audit.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def table_schema(cur, tname):
    return q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type,
               a.attnotnull as not_null,
               pg_get_expr(d.adbin, d.adrelid) as default
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
        where n.nspname = 'public' and c.relname = %s
          and a.attnum > 0 and not a.attisdropped
        order by a.attnum
    """, (tname,))


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-20", "tables": {}, "enums": {}, "constraints": {}, "triggers": {}, "functions": {}, "f014": {}, "rls": {}}

    # 1. Marketplace + booking tables — list with row counts + RLS state
    target_tables = [
        'properties', 'property_ownerships', 'property_agent_assignments',
        'property_documents', 'property_facilities', 'property_images',
        'units', 'unit_facilities', 'unit_images',
        'bookings', 'booking_items', 'booking_status_history',
        'booking_cancellations', 'booking_checkins', 'booking_checkouts',
        'booking_cost_breakdowns', 'booking_financial_allocations',
        'booking_idempotency_keys',
        'payment_attempts', 'payment_methods',
        'favourites',
    ]
    for t in target_tables:
        info = q(cur, """
            select c.relname, c.relrowsecurity as rls_enabled,
                   c.relforcerowsecurity as rls_forced,
                   (select rolname from pg_roles where oid = c.relowner) as owner,
                   c.reltuples::bigint as est_rows
            from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = %s
        """, (t,))
        if info:
            row = info[0]
            # actual row count
            try:
                cur.execute(f"select count(*) from public.{t}")
                row["actual_rows"] = cur.fetchone()[0]
            except Exception as e:
                conn.rollback()
                row["actual_rows"] = f"ERROR: {e}"
            row["columns"] = table_schema(cur, t)
            out["tables"][t] = row

    # 2. Enums related to bookings
    out["enums"] = q(cur, """
        select t.typname, e.enumlabel
        from pg_type t
        join pg_enum e on e.enumtypid = t.oid
        join pg_namespace n on n.oid = t.typnamespace
        where n.nspname = 'public'
          and t.typname in ('property_status','unit_status','booking_status',
                            'payment_status','payment_attempt_status',
                            'assignment_status','ownership_type','rental_period',
                            'cancellation_reason','checkout_method','checkin_method')
        order by t.typname, e.enumsortorder
    """)

    # 3. Constraints on booking-related tables (UNIQUE, CHECK, EXCLUSION, FK)
    out["constraints"] = q(cur, """
        select c.relname as table_name,
               k.conname as constraint_name,
               k.contype as type,
               pg_get_constraintdef(k.oid) as definition
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('properties','property_ownerships','property_agent_assignments',
                            'units','bookings','booking_items','booking_status_history',
                            'booking_cancellations','booking_idempotency_keys')
        order by c.relname, k.contype, k.conname
    """)

    # 4. Indexes on booking-related tables (look for GiST/exclusion candidates)
    out["indexes"] = q(cur, """
        select c.relname as table_name, i.relname as index_name,
               am.amname as index_type,
               ix.indisunique, ix.indisvalid,
               ix.indpred is not null as is_partial,
               pg_get_indexdef(ix.indexrelid) as definition
        from pg_index ix
        join pg_class i on i.oid = ix.indexrelid
        join pg_class c on c.oid = ix.indrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_am am on am.oid = i.relam
        where n.nspname = 'public'
          and c.relname in ('bookings','booking_items','property_ownerships',
                            'property_agent_assignments','units','booking_idempotency_keys')
        order by c.relname, i.relname
    """)

    # 5. F-014 status: btree_gist installed? any EXCLUDE constraints?
    out["f014"]["btree_gist_installed"] = q(cur, """
        select extname, extversion from pg_extension where extname = 'btree_gist'
    """)
    out["f014"]["exclusion_constraints"] = q(cur, """
        select c.relname, k.conname, pg_get_constraintdef(k.oid)
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and k.contype = 'x'
    """)
    # Check for existing overlapping bookings (the data-level gap F-014 flags)
    # Bookings hold date range + status; booking_items link a booking to a unit_id.
    # Overlap = two booking_items on the same unit_id whose parent bookings
    # have overlapping [check_in_date, check_out_date) ranges AND both are
    # in active statuses (draft, pending_payment, payment_processing,
    # confirmed, checked_in, occupied).
    out["f014"]["existing_overlapping_bookings"] = q(cur, """
        select bi1.unit_id,
               b1.id as booking_id_1, b1.status as status_1,
               b1.check_in_date as ci_1, b1.check_out_date as co_1,
               b2.id as booking_id_2, b2.status as status_2,
               b2.check_in_date as ci_2, b2.check_out_date as co_2
        from public.booking_items bi1
        join public.bookings b1 on b1.id = bi1.booking_id
        join public.booking_items bi2 on bi2.unit_id = bi1.unit_id
        join public.bookings b2 on b2.id = bi2.booking_id
        where bi1.id < bi2.id  -- avoid duplicate pairs and self-pairs
          and b1.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and b2.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and daterange(b1.check_in_date, b1.check_out_date, '[)') &&
              daterange(b2.check_in_date, b2.check_out_date, '[)')
        order by bi1.unit_id, b1.check_in_date
        limit 50
    """)

    # 6. Triggers on booking-related tables
    out["triggers"] = q(cur, """
        select c.relname as table_name, t.tgname, pg_get_triggerdef(t.oid) as definition
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('bookings','booking_items','booking_status_history',
                            'properties','property_ownerships','units')
          and not t.tgisinternal
        order by c.relname, t.tgname
    """)

    # 7. Booking-related functions (SD + INVOKER)
    out["functions"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer,
               (select rolname from pg_roles where oid = p.proowner) as owner
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and (p.proname like '%%booking%%' or p.proname like '%%create_booking%%'
               or p.proname like '%%cancel_booking%%' or p.proname like '%%expire%%'
               or p.proname like '%%landlord_check%%' or p.proname like '%%process_verified_payment%%'
               or p.proname like '%%calculate_booking%%' or p.proname like '%%hold%%'
               or p.proname in ('assign_role','owns_property','has_active_assignment','can_manage_property'))
        order by p.proname
    """)

    # 8. RLS policies on booking-related tables
    out["rls"] = q(cur, """
        select c.relname as table_name, p.polname,
               case p.polcmd when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT'
                  when 'w' then 'UPDATE' when 'd' then 'DELETE' end as cmd,
               array(select rolname from pg_roles where oid = any(p.polroles)) as roles,
               pg_get_expr(p.polqual, p.polrelid) as using_expr,
               pg_get_expr(p.polwithcheck, p.polrelid) as with_check
        from pg_policy p
        join pg_class c on c.oid = p.polrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname in ('bookings','booking_items','booking_status_history',
                            'properties','property_ownerships','property_agent_assignments','units')
        order by c.relname, p.polname
    """)

    # 9. Booking-related grants to anon/authenticated
    out["grants_summary"] = q(cur, """
        select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privs
        from information_schema.role_table_grants
        where table_schema = 'public'
          and table_name in ('bookings','booking_items','properties','property_ownerships',
                             'property_agent_assignments','units','booking_status_history')
          and grantee in ('anon','authenticated','service_role')
        group by table_name, grantee
        order by table_name, grantee
    """)

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== PHASE 4 BASELINE AUDIT SUMMARY ===")
    print(f"Tables inspected: {len(out['tables'])}")
    for tname, info in out["tables"].items():
        print(f"  {tname:<35} rows={info['actual_rows']!s:<6} rls={'Y' if info['rls_enabled'] else 'N'} forced={'Y' if info['rls_forced'] else 'N'} cols={len(info['columns'])}")
    print(f"\nEnums: {len(out['enums'])} entries")
    print(f"Constraints: {len(out['constraints'])}")
    print(f"Indexes: {len(out['indexes'])}")
    print(f"Triggers: {len(out['triggers'])}")
    print(f"Functions: {len(out['functions'])}")
    print(f"RLS policies: {len(out['rls'])}")
    print(f"\nF-014 status:")
    print(f"  btree_gist installed: {len(out['f014']['btree_gist_installed']) > 0}")
    print(f"  exclusion constraints: {len(out['f014']['exclusion_constraints'])}")
    print(f"  existing overlapping bookings: {len(out['f014']['existing_overlapping_bookings'])}")
    conn.close()


if __name__ == "__main__":
    main()
