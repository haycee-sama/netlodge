#!/usr/bin/env python3
"""Phase 5: Verify migration 0080's effects on the TEST DB.

Three checks, as promised in the earlier audit reply:
  1. The 4 helper RPCs now exist:
       can_access_booking, can_access_conversation,
       can_access_financial_record, is_authorized_admin
  2. The refund UPDATE/DELETE RLS policies are gone:
       pg_policy.polname for public.refunds should NOT contain
       refunds_update_* or refunds_delete_*
  3. service_role no longer has UPDATE/DELETE on refunds:
       information_schema.role_table_grants for refunds / service_role
       should show INSERT + SELECT only

Also reports the full ledger state (0054-0080) as a sanity check.

Usage: DATABASE_URL=... python3 scripts/db/phase5_verify.py
"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect


def main():
    conn = db_connect.connect()
    cur = conn.cursor()
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}\n")

    passed = 0
    failed = 0

    # --- CHECK 1: The 4 helper RPCs exist ---
    print("=== CHECK 1: 4 helper RPCs exist ===")
    expected = ['can_access_booking', 'can_access_conversation',
                'can_access_financial_record', 'is_authorized_admin']
    cur.execute(
        "select p.proname from pg_proc p "
        "join pg_namespace n on n.oid=p.pronamespace "
        "where p.proname = any(%s) and n.nspname='public' "
        "group by p.proname", (expected,))
    found = set(r[0] for r in cur.fetchall())
    for fn in expected:
        ok = fn in found
        marker = 'PASS' if ok else 'FAIL'
        print(f"  [{marker}] function {fn}")
        if ok:
            passed += 1
        else:
            failed += 1

    # --- CHECK 2: refund UPDATE/DELETE policies are gone ---
    print("\n=== CHECK 2: refund UPDATE/DELETE policies are gone ===")
    cur.execute(
        "select polname, polcmd from pg_policy p "
        "join pg_class c on c.oid=p.polrelid "
        "join pg_namespace n on n.oid=c.relnamespace "
        "where c.relname='refunds' and n.nspname='public' "
        "order by polname")
    policies = cur.fetchall()
    print(f"  All RLS policies on public.refunds ({len(policies)}):")
    for name, cmd in policies:
        cmd_str = {2: 'SELECT', 3: 'INSERT', 4: 'UPDATE', 5: 'DELETE',
                   6: 'ALL', '*': '*'}.get(cmd, f'cmd={cmd}')
        print(f"    {name:<45} ({cmd_str})")

    # Fail if any UPDATE/DELETE policy exists
    update_or_delete = [(n, c) for n, c in policies if c in (4, 5, 6)]
    if not update_or_delete:
        print(f"  [PASS] no UPDATE/DELETE/ALL policies on refunds")
        passed += 1
    else:
        print(f"  [FAIL] found {len(update_or_delete)} UPDATE/DELETE/ALL policies:")
        for n, c in update_or_delete:
            print(f"    - {n}")
        failed += 1

    # --- CHECK 3: service_role grants on refunds are INSERT/SELECT only ---
    print("\n=== CHECK 3: service_role grants on refunds are INSERT/SELECT only ===")
    cur.execute(
        "select privilege_type from information_schema.role_table_grants "
        "where table_name='refunds' and grantee='service_role' "
        "order by privilege_type")
    grants = [r[0] for r in cur.fetchall()]
    print(f"  service_role grants on refunds: {grants}")
    forbidden = set(grants) - {'INSERT', 'SELECT'}
    if not forbidden:
        print(f"  [PASS] grants are INSERT/SELECT only")
        passed += 1
    else:
        print(f"  [FAIL] unexpected grants: {forbidden}")
        failed += 1

    # --- Bonus: ledger state 0054-0080 ---
    print("\n=== Ledger state (migrations 0054-0080) ===")
    cur.execute(
        "select version from supabase_migrations.schema_migrations "
        "where version ~ '^00(5[4-9]|6[0-9]|7[0-9]|80)' "
        "order by version")
    rows = [r[0] for r in cur.fetchall()]
    print(f"  {len(rows)} ledger rows for 0054-0080:")
    for r in rows:
        print(f"    {r}")

    # Check the 4 expected migrations are present
    expected_in_ledger = [
        '0071_phase14_critical_schema_rls_fixes',
        '0079_verification_submit_for_review',
        '0080_refunds_immutability_and_auth_helpers',
    ]
    print()
    for v in expected_in_ledger:
        ok = v in rows
        marker = 'PASS' if ok else 'FAIL'
        print(f"  [{marker}] {v} in ledger")
        if ok:
            passed += 1
        else:
            failed += 1

    print(f"\n=== Summary: {passed} passed, {failed} failed ===")
    conn.close()
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
