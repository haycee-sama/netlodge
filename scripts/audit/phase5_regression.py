#!/usr/bin/env python3
"""Phase 5 §20 — Regression: confirm Phase 2/3/4/4.1 invariants still hold
after Phase 5 migrations (0099-0102) were applied.

Phase 5 migrations are additive (currency columns, CHECKs, indexes, views,
one generated column). None modify booking/ownership/auth functions. So the
Phase 4 + 4.1 invariants should be unchanged. This script verifies the
critical invariants from each phase are still present.
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase5/regression_results.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def check(cur, name, sql, expected_min=1):
    rows = q(cur, sql)
    ok = len(rows) >= expected_min
    return (name, ok, f"count={len(rows)} (expected >= {expected_min})")


def main():
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    results = []

    # Phase 2 (identity/authz) invariants
    results.append(check(cur, "P2: admin_action_approvals table exists",
        "select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='admin_action_approvals'"))
    results.append(check(cur, "P2: admin_invitations table exists",
        "select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='admin_invitations'"))
    results.append(check(cur, "P2: property_ownerships_one_primary_per_property_idx",
        "select 1 from pg_class i where i.relname='property_ownerships_one_primary_per_property_idx'"))
    results.append(check(cur, "P2: assignment_agent_not_owner CHECK",
        "select 1 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='property_agent_assignments' and k.conname='assignment_agent_not_owner'"))

    # Phase 3 (security) invariants
    results.append(check(cur, "P3: payment_methods FORCE RLS",
        "select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='payment_methods' and c.relforcerowsecurity=true"))
    results.append(check(cur, "P3: anon no EXECUTE on transfer_property_ownership",
        "select 1 where not has_function_privilege('anon', 'public.transfer_property_ownership(uuid, uuid, uuid, numeric, text, text, uuid)', 'EXECUTE')"))

    # Phase 4 (marketplace) invariants
    results.append(check(cur, "P4: btree_gist installed",
        "select 1 from pg_extension where extname='btree_gist'"))
    results.append(check(cur, "P4: booking_items_no_overlap_active EXCLUDE",
        "select 1 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='booking_items' and k.conname='booking_items_no_overlap_active'"))
    results.append(check(cur, "P4: 0 overlapping active bookings",
        "select 1 where 0 = (select count(*) from public.booking_items bi1 join public.bookings b1 on b1.id=bi1.booking_id join public.booking_items bi2 on bi2.unit_id=bi1.unit_id join public.bookings b2 on b2.id=bi2.booking_id where bi1.id < bi2.id and b1.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied') and b2.status in ('draft','pending_payment','payment_processing','confirmed','checked_in','occupied') and daterange(b1.check_in_date, b1.check_out_date, '[)') && daterange(b2.check_in_date, b2.check_out_date, '[)'))"))
    results.append(check(cur, "P4: units soft-delete (deleted_at column)",
        "select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='units' and a.attname='deleted_at'"))

    # Phase 4.1 invariants
    results.append(check(cur, "P4.1: expire_overlapping_holds_for_unit exists",
        "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='expire_overlapping_holds_for_unit'"))
    results.append(check(cur, "P4.1: cancel_booking_system exists",
        "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='cancel_booking_system'"))
    results.append(check(cur, "P4.1: cancellation_actor_type enum",
        "select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='cancellation_actor_type'"))
    results.append(check(cur, "P4.1: bookings.cancelled_by_type column",
        "select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='bookings' and a.attname='cancelled_by_type'"))

    # Phase 5 invariants (new)
    results.append(check(cur, "P5: refunds.currency column + CHECK (0099)",
        "select 1 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='refunds' and k.conname='refunds_currency_check'"))
    results.append(check(cur, "P5: refunds_one_active_per_booking_idx (0100)",
        "select 1 from pg_class i where i.relname='refunds_one_active_per_booking_idx'"))
    results.append(check(cur, "P5: payment_attempts.provider_tx_ref column (0100)",
        "select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='payment_attempts' and a.attname='provider_tx_ref'"))
    results.append(check(cur, "P5: run_financial_reconciliation function (0101)",
        "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_financial_reconciliation'"))
    results.append(check(cur, "P5: v_unbalanced_journals view (0101)",
        "select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='v_unbalanced_journals' and c.relkind='v'"))
    results.append(check(cur, "P5: financial_ledger_entries_reversal_of_idx (0102)",
        "select 1 from pg_class i where i.relname='financial_ledger_entries_reversal_of_idx'"))

    # Ledger: all migrations intact
    cur.execute("select count(*) as cnt from supabase_migrations.schema_migrations where version in ('0081_admin_action_approvals','0082_admin_invitations','0083_user_permissions_hardening','0084_property_constraints','0085_rls_and_grants','0086_revoke_anon_function_execute','0087_revoke_destructive_privs','0088_force_rls_selective','0089_storage_bucket_hardening','0090_fix_get_user_balance','0091_install_btree_gist_resolve_overlap','0092_booking_items_gist_exclusion','0093_property_ownership_transfer','0094_update_create_booking_add_batch_expiry','0095_units_inventory_hardening','0096_expired_hold_release_in_create_booking','0097_system_actor_cancellation','0098_fix_create_booking_cost_breakdowns_columns','0099_currency_completeness','0100_duplicate_prevention','0101_reconciliation_views','0102_f002_financial_fk_indexes')")
    ledger_count = cur.fetchone()[0]
    results.append(("LEDGER: 22 migrations intact (0081-0102)", ledger_count == 22, f"count={ledger_count}/22"))

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    out = {
        "ident": ident,
        "captured_at": "2026-11-20",
        "total": total,
        "passed": passed,
        "failed": total - passed,
        "results": [{"name": n, "passed": ok, "detail": d} for n, ok, d in results],
    }
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print(f"PHASE 5 §20 REGRESSION: {passed}/{total} PASS")
    print("=" * 72)
    for n, ok, d in results:
        print(f"  {'✓' if ok else '✗'} {n}: {d}")
    conn.close()
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
