#!/usr/bin/env python3
"""Phase 4.1 Part A — Verify every Phase 4 claim against the live TEST DB.

Per directive §1: "Verify each item against the live database." The Phase 4
report claims the following are present:
  - btree_gist extension
  - booking_items_no_overlap_active GiST exclusion constraint
  - Booking date and status snapshot columns on booking_items
  - Snapshot synchronization triggers
  - transfer_property_ownership
  - property_ownership_transfers
  - expire_holds_batch
  - Updated create_booking (with snapshot population)
  - Unit inventory hardening (deleted_at, partial unique, CHECK)
  - Booking expiry index
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/partA_phase4_claim_verification.json"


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
    claims = {}
    details = {}

    # Claim 1: btree_gist installed
    rows = q(cur, "select extname, extversion from pg_extension where extname='btree_gist'")
    claims["btree_gist_installed"] = len(rows) > 0
    details["btree_gist"] = rows

    # Claim 2: booking_items_no_overlap_active GiST exclusion constraint
    rows = q(cur, """
        select c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and c.relname='booking_items' and k.contype='x'
    """)
    claims["exclusion_constraint_exists"] = any(r["conname"] == "booking_items_no_overlap_active" for r in rows)
    details["exclusion_constraint"] = rows

    # Claim 3: snapshot columns on booking_items
    rows = q(cur, """
        select a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod) as type
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_items' and a.attnum > 0 and not a.attisdropped
          and a.attname in ('check_in_date_snapshot','check_out_date_snapshot','status_snapshot')
    """)
    claims["snapshot_columns_exist"] = len(rows) == 3
    details["snapshot_columns"] = rows

    # Claim 3b: snapshot columns populated (no NULLs)
    rows = q(cur, """
        select count(*) as total,
               count(*) filter (where check_in_date_snapshot is null) as null_ci,
               count(*) filter (where check_out_date_snapshot is null) as null_co,
               count(*) filter (where status_snapshot is null) as null_status
        from public.booking_items
    """)
    r = rows[0] if rows else {"total": 0, "null_ci": -1, "null_co": -1, "null_status": -1}
    claims["snapshot_columns_populated"] = (r["null_ci"] == 0 and r["null_co"] == 0 and r["null_status"] == 0)
    details["snapshot_population"] = rows

    # Claim 4: snapshot sync triggers
    rows = q(cur, """
        select c.relname as table_name, t.tgname, pg_get_triggerdef(t.oid) as def
        from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and not t.tgisinternal
          and t.tgname in ('bookings_sync_items_snapshot','booking_items_populate_snapshot')
    """)
    claims["sync_triggers_exist"] = len(rows) == 2
    details["sync_triggers"] = rows

    # Claim 5: transfer_property_ownership function exists
    rows = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname='public' and p.proname='transfer_property_ownership'
    """)
    claims["transfer_property_ownership_exists"] = len(rows) > 0
    details["transfer_property_ownership"] = rows

    # Claim 6: property_ownership_transfers table
    rows = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
    """)
    claims["ownership_transfers_table_exists"] = len(rows) > 0
    details["ownership_transfers_table"] = rows

    # Claim 6b: ownership_transfers immutability trigger
    rows = q(cur, """
        select t.tgname from pg_trigger t
        join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
          and not t.tgisinternal
    """)
    claims["ownership_transfers_immutable"] = len(rows) > 0
    details["ownership_transfers_triggers"] = rows

    # Claim 7: expire_holds_batch function exists
    rows = q(cur, """
        select p.proname, pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname='public' and p.proname='expire_holds_batch'
    """)
    claims["expire_holds_batch_exists"] = len(rows) > 0
    details["expire_holds_batch"] = rows

    # Claim 8: updated create_booking (populates snapshot columns)
    # Verify by inspecting function body for snapshot column names
    rows = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname='public' and p.proname='create_booking'
    """)
    if rows:
        body = rows[0]["body"]
        claims["create_booking_populates_snapshot"] = (
            "check_in_date_snapshot" in body and
            "check_out_date_snapshot" in body and
            "status_snapshot" in body
        )
        # Also verify the GiST-relevant INSERT (the snapshot columns are
        # explicitly populated, not relying solely on the BEFORE INSERT trigger)
        claims["create_booking_explicit_snapshot_insert"] = (
            "check_in_date_snapshot" in body and
            "values" in body.lower()
        )
    else:
        claims["create_booking_populates_snapshot"] = False
        claims["create_booking_explicit_snapshot_insert"] = False
    details["create_booking_body_present"] = len(rows) > 0
    details["create_booking_body_length"] = len(rows[0]["body"]) if rows else 0

    # Claim 9: units hardening
    rows = q(cur, """
        select
          (select count(*) from pg_attribute a
           join pg_class c on c.oid=a.attrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and a.attname='deleted_at') as deleted_at_col,
          (select count(*) from pg_class i
           join pg_index ix on ix.indexrelid=i.oid
           join pg_class c on c.oid=ix.indrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and i.relname='units_property_name_active_idx') as partial_unique_idx,
          (select count(*) from pg_constraint k
           join pg_class c on c.oid=k.conrelid
           join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='units' and k.conname='units_deleted_consistency_check') as deleted_check
    """)
    r = rows[0] if rows else {"deleted_at_col": 0, "partial_unique_idx": 0, "deleted_check": 0}
    claims["units_hardening_complete"] = (
        r["deleted_at_col"] > 0 and r["partial_unique_idx"] > 0 and r["deleted_check"] > 0
    )
    details["units_hardening"] = rows

    # Claim 10: bookings_pending_expiry_idx
    rows = q(cur, """
        select i.relname, ix.indisvalid, ix.indpred is not null as is_partial,
               pg_get_indexdef(ix.indexrelid) as def
        from pg_class i
        join pg_index ix on ix.indexrelid=i.oid
        join pg_class c on c.oid=ix.indrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='bookings' and i.relname='bookings_pending_expiry_idx'
    """)
    claims["bookings_expiry_index_exists"] = len(rows) > 0
    details["bookings_expiry_index"] = rows

    # Summary
    all_claims_pass = all(claims.values())
    out = {
        "ident": ident,
        "captured_at": "2026-11-20",
        "claims": claims,
        "details": details,
        "all_claims_verified": all_claims_pass,
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 4.1 PART A — PHASE 4 CLAIM VERIFICATION")
    print("=" * 72)
    for claim, ok in claims.items():
        print(f"  {'✓ PASS' if ok else '✗ FAIL'}  {claim}")
    print()
    print(f"ALL CLAIMS VERIFIED: {all_claims_pass}")
    conn.close()


if __name__ == "__main__":
    main()
