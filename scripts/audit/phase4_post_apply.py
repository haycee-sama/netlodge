#!/usr/bin/env python3
"""Phase 4 — Post-apply evidence capture."""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4/post_apply_state.json"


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

    # 1. Phase 4 migration ledger
    out["phase4_ledger"] = q(cur, """
        select version, name from supabase_migrations.schema_migrations
        where version in ('0091_install_btree_gist_resolve_overlap',
                          '0092_booking_items_gist_exclusion',
                          '0093_property_ownership_transfer',
                          '0094_update_create_booking_add_batch_expiry',
                          '0095_units_inventory_hardening')
        order by version
    """)

    # 2. btree_gist installed?
    out["btree_gist_installed"] = q(cur, """
        select extname, extversion from pg_extension where extname = 'btree_gist'
    """)

    # 3. EXCLUDE constraint on booking_items
    out["exclusion_constraints"] = q(cur, """
        select c.relname, k.conname, pg_get_constraintdef(k.oid)
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and k.contype = 'x'
    """)

    # 4. Existing overlapping bookings (should be 0)
    out["overlapping_bookings_count"] = q(cur, """
        select count(*) as overlap_count
        from public.booking_items bi1
        join public.bookings b1 on b1.id = bi1.booking_id
        join public.booking_items bi2 on bi2.unit_id = bi1.unit_id
        join public.bookings b2 on b2.id = bi2.booking_id
        where bi1.id < bi2.id
          and b1.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and b2.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied')
          and daterange(b1.check_in_date, b1.check_out_date, '[)') &&
              daterange(b2.check_in_date, b2.check_out_date, '[)')
    """)

    # 5. booking_items snapshot columns populated?
    out["booking_items_snapshot_population"] = q(cur, """
        select count(*) as total_items,
               count(*) filter (where check_in_date_snapshot is not null) as with_ci,
               count(*) filter (where check_out_date_snapshot is not null) as with_co,
               count(*) filter (where status_snapshot is not null) as with_status
        from public.booking_items
    """)

    # 6. New functions exist?
    out["new_functions"] = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public'
          and p.proname in ('transfer_property_ownership','expire_holds_batch',
                            'sync_booking_items_snapshot','populate_booking_items_snapshot',
                            'prevent_property_ownership_transfer_modification')
        order by p.proname
    """)

    # 7. New table property_ownership_transfers exists?
    out["new_tables"] = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled
        from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
    """)

    # 8. units deleted_at column + partial unique index
    out["units_hardening"] = q(cur, """
        select
          (select count(*) from pg_attribute a
           join pg_class c on c.oid=a.attrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and a.attname='deleted_at') as deleted_at_col_exists,
          (select count(*) from pg_class i
           join pg_index ix on ix.indexrelid=i.oid
           join pg_class c on c.oid=ix.indrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and i.relname='units_property_name_active_idx') as partial_unique_idx_exists,
          (select count(*) from pg_constraint k
           join pg_class c on c.oid=k.conrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and k.conname='units_deleted_consistency_check') as deleted_check_exists
    """)

    # 9. Bookings expiry index
    out["bookings_expiry_index"] = q(cur, """
        select count(*) as exists_count
        from pg_class i
        join pg_index ix on ix.indexrelid=i.oid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and i.relname='bookings_pending_expiry_idx'
    """)

    # 10. Summary
    out["summary"] = {
        "phase4_migrations_applied": len(out["phase4_ledger"]),
        "btree_gist_installed": len(out["btree_gist_installed"]) > 0,
        "exclusion_constraints_count": len(out["exclusion_constraints"]),
        "overlapping_bookings_count": out["overlapping_bookings_count"][0]["overlap_count"] if out["overlapping_bookings_count"] else -1,
        "booking_items_snapshot_populated": (
            out["booking_items_snapshot_population"][0]["total_items"] ==
            out["booking_items_snapshot_population"][0]["with_ci"] ==
            out["booking_items_snapshot_population"][0]["with_co"] ==
            out["booking_items_snapshot_population"][0]["with_status"]
        ) if out["booking_items_snapshot_population"] else False,
        "new_functions_count": len(out["new_functions"]),
        "new_tables_count": len(out["new_tables"]),
        "units_hardening_complete": (
            out["units_hardening"][0]["deleted_at_col_exists"] > 0 and
            out["units_hardening"][0]["partial_unique_idx_exists"] > 0 and
            out["units_hardening"][0]["deleted_check_exists"] > 0
        ) if out["units_hardening"] else False,
        "bookings_expiry_index_present": out["bookings_expiry_index"][0]["exists_count"] > 0 if out["bookings_expiry_index"] else False,
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print()
    print("=== PHASE 4 POST-APPLY SUMMARY ===")
    for k, v in out["summary"].items():
        print(f"  {k}: {v}")
    conn.close()


if __name__ == "__main__":
    main()
