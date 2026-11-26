#!/usr/bin/env python3
"""Phase 5 §7 — Financial baseline audit.

Per directive §7: inspect and document all existing financial tables,
functions, RLS policies, grants, and assess the 14 financial risks.

Tables to look for (per directive §7.1):
  - bookings, booking_items
  - payment_attempts, payment_methods
  - Refund-related tables
  - Commission-related tables
  - Landlord payout tables
  - Wallet/balance tables
  - Financial ledger tables (we already saw financial_ledger_entries)
  - Settlement tables
  - Platform fee configuration
  - Booking finance allocation records
  - Payment webhook/callback records
  - Financial audit records

Functions to inspect (per directive §7.2):
  - create_payment_attempt
  - verify_payment
  - process_verified_payment
  - allocate_booking_finances
  - calculate_booking_cost
  - get_booking_pricing
  - refund-related functions
  - payout-related functions

14 financial risks (per directive §7.3):
  1. Booking marked paid without verified payment evidence
  2. One provider transaction credited more than once
  3. Payment callbacks replayed
  4. Two payment workers processing same transaction concurrently
  5. Refund exceeds captured amount
  6. Refund processed twice
  7. Commission calculations altered after booking confirmation
  8. Landlord earnings paid twice
  9. Admin silently modifies financial history
  10. Financial records deleted by ordinary users
  11. Financial amounts stored with unsuitable precision
  12. Currency not explicitly represented
  13. Financial operations lack actor/timestamp records
  14. Bookings/payments/refunds/commissions/payouts cannot be reconciled
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase5/baseline_financial_audit.json"


def q(cur, sql, params=None):
    if params is None:
        cur.execute(sql)
    else:
        cur.execute(sql, params)
    return [dict(zip([c.name for c in cur.description], r)) for r in cur.fetchall()]


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    conn = db_connect.connect()
    ident = db_connect.assert_test_db(conn)
    cur = conn.cursor()
    out = {"ident": ident, "captured_at": "2026-11-20", "tables": {}, "functions": {}, "risks": {}}

    # ─── 7.1 Discover all financial tables ───
    # Heuristic: tables whose name contains financial keywords OR that have
    # FK to bookings / payment_attempts / refunds / payouts / ledger
    out["tables"]["discovery_query"] = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
               c.reltuples::bigint as est_rows
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and (c.relname like '%payment%' or c.relname like '%refund%'
               or c.relname like '%payout%' or c.relname like '%ledger%'
               or c.relname like '%wallet%' or c.relname like '%balance%'
               or c.relname like '%commission%' or c.relname like '%earning%'
               or c.relname like '%settlement%' or c.relname like '%fee%'
               or c.relname like '%allocation%' or c.relname like '%financial%'
               or c.relname like '%booking%' or c.relname like '%invoice%')
        order by c.relname
    """)

    # For each discovered table, get columns + row count + RLS policies
    financial_tables = [r["relname"] for r in out["tables"]["discovery_query"]]
    out["tables"]["detailed"] = {}
    for tname in financial_tables:
        info = {"columns": [], "actual_rows": 0, "rls_policies": [], "grants": []}
        # Columns
        info["columns"] = q(cur, """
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
        # Actual row count
        try:
            cur.execute(f"select count(*) from public.{tname}")
            info["actual_rows"] = cur.fetchone()[0]
        except Exception as e:
            conn.rollback()
            info["actual_rows"] = f"ERROR: {e}"
        # RLS policies
        info["rls_policies"] = q(cur, """
            select p.polname,
                   case p.polcmd when '*' then 'ALL' when 'r' then 'SELECT' when 'a' then 'INSERT'
                      when 'w' then 'UPDATE' when 'd' then 'DELETE' end as cmd,
                   pg_get_expr(p.polqual, p.polrelid) as using_expr,
                   pg_get_expr(p.polwithcheck, p.polrelid) as with_check
            from pg_policy p
            join pg_class c on c.oid = p.polrelid
            join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = %s
            order by p.polname
        """, (tname,))
        # Grants
        info["grants"] = q(cur, """
            select grantee, privilege_type
            from information_schema.role_table_grants
            where table_schema = 'public' and table_name = %s
              and grantee in ('anon', 'authenticated', 'service_role')
            order by grantee, privilege_type
        """, (tname,))
        out["tables"]["detailed"][tname] = info

    # ─── 7.2 Discover financial functions ───
    out["functions"] = q(cur, """
        select p.proname,
               pg_get_function_identity_arguments(p.oid) as args,
               p.prosecdef as security_definer,
               (select rolname from pg_roles where oid = p.proowner) as owner
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and (p.proname like '%payment%' or p.proname like '%refund%'
               or p.proname like '%payout%' or p.proname like '%allocate%'
               or p.proname like '%calculate_booking%' or p.proname like '%get_booking%'
               or p.proname like '%verify%' or p.proname like '%process%'
               or p.proname like '%balance%' or p.proname like '%ledger%'
               or p.proname like '%commission%' or p.proname like '%earning%')
        order by p.proname
    """)

    # ─── 7.3 Financial risk assessment ───
    # Risk 1: Can a booking be marked paid without verified payment evidence?
    # Check process_verified_payment — does it require a verified provider tx ref?
    out["risks"]["1_paid_without_verified_evidence"] = q(cur, """
        select pg_get_functiondef(p.oid) as body
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='process_verified_payment'
    """)

    # Risk 2: One provider transaction credited more than once
    # Check if payment_attempts has a UNIQUE constraint on provider_reference
    out["risks"]["2_provider_reference_uniqueness"] = q(cur, """
        select c.relname, k.conname, pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and c.relname='payment_attempts'
          and k.contype='u'
    """)

    # Risk 5: Refund exceeds captured amount
    # Check refunds table for amount constraints
    out["risks"]["5_refund_amount_constraints"] = q(cur, """
        select c.relname, k.conname, pg_get_constraintdef(k.oid) as def
        from pg_constraint k
        join pg_class c on c.oid = k.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public' and c.relname='refunds' and k.contype='c'
    """)

    # Risk 11: Financial amounts stored with unsuitable precision (floating-point?)
    out["risks"]["11_floating_point_amounts"] = q(cur, """
        select c.relname, a.attname,
               pg_catalog.format_type(a.atttypid, a.atttypmod) as type
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_type t on t.oid = a.atttypid
        where n.nspname = 'public'
          and c.relname in ('payment_attempts','refunds','booking_cost_breakdowns',
                            'booking_financial_allocations','financial_ledger_entries',
                            'landlord_payouts','platform_config')
          and t.typname in ('real','double precision','float4','float8')
          and a.attname like '%amount%' or a.attname like '%kobo%' or a.attname like '%fee%'
    """)

    # Risk 12: Currency explicitly represented?
    out["risks"]["12_currency_columns"] = q(cur, """
        select c.relname, a.attname,
               pg_catalog.format_type(a.atttypid, a.atttypmod) as type
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public'
          and c.relname in ('payment_attempts','refunds','booking_cost_breakdowns',
                            'booking_financial_allocations','financial_ledger_entries')
          and a.attname like '%currency%'
        order by c.relname
    """)

    # Risk 9/10: Are financial tables RLS-protected? Are DELETE/UPDATE restricted?
    out["risks"]["9_10_financial_table_rls"] = q(cur, """
        select c.relname, c.relrowsecurity as rls_enabled,
               c.relforcerowsecurity as rls_forced
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname='public'
          and c.relname in ('payment_attempts','refunds','booking_cost_breakdowns',
                            'booking_financial_allocations','financial_ledger_entries',
                            'landlord_payouts')
        order by c.relname
    """)

    conn.close()
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}\n")
    print("=" * 72)
    print("PHASE 5 §7 — FINANCIAL BASELINE AUDIT")
    print("=" * 72)
    print(f"\nDiscovered financial tables: {len(financial_tables)}")
    for t in financial_tables:
        info = out["tables"]["detailed"][t]
        rls = "Y" if info["columns"] else "N"
        print(f"  {t:<40} rows={info['actual_rows']!s:<6} rls_policies={len(info['rls_policies'])}")
    print(f"\nDiscovered financial functions: {len(out['functions'])}")
    for f in out["functions"][:20]:
        sd = "SD" if f["security_definer"] else "  "
        print(f"  {sd} {f['proname']}({f['args'][:60]}) owner={f['owner']}")
    print(f"\nRisk assessments captured: {len(out['risks'])} areas")
    print(f"  Risk 2 (provider_reference UNIQUE): {len(out['risks']['2_provider_reference_uniqueness'])} constraints")
    print(f"  Risk 5 (refund amount CHECKs): {len(out['risks']['5_refund_amount_constraints'])} constraints")
    print(f"  Risk 11 (floating-point amounts): {len(out['risks']['11_floating_point_amounts'])} columns")
    print(f"  Risk 12 (currency columns): {len(out['risks']['12_currency_columns'])} columns")


if __name__ == "__main__":
    main()
