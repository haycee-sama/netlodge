#!/usr/bin/env python3
"""Verify schema completeness + security after fresh install.

Checks: key tables, functions, triggers, RLS, constraints, indexes,
SECURITY DEFINER search_path pinning, storage policies, extensions.
"""
import psycopg2, sys

def main():
    if len(sys.argv) < 2:
        print("Usage: verify_schema.py <DATABASE_URL>")
        return 1
    dsn = sys.argv[1]
    conn = psycopg2.connect(dsn); conn.autocommit = True; cur = conn.cursor()
    passed = 0; failed = 0
    def check(name, sql, expected=True):
        nonlocal passed, failed
        try:
            cur.execute(sql)
            val = cur.fetchone()[0]
            ok = (val == expected) if expected is not None else bool(val)
            if ok: passed += 1
            else:
                failed += 1
                print(f"  [FAIL] {name}: got {val}, expected {expected}")
        except Exception as e:
            conn.rollback()
            failed += 1
            print(f"  [ERROR] {name}: {str(e)[:80]}")

    # Key tables
    for t in ['profiles','roles','permissions','bookings','payment_attempts',
              'financial_ledger_entries','audit_logs','security_events',
              'verification_cases','properties','refunds','conversations']:
        check(f"table:{t}", f"select exists(select 1 from information_schema.tables where table_schema='public' and table_name='{t}')", True)
    # Key functions
    for fn in ['has_permission','create_booking','run_financial_reconciliation',
               'can_access_booking','can_access_conversation','can_access_financial_record',
               'is_authorized_admin','has_prior_qualifying_booking','sync_property_verification_status']:
        check(f"function:{fn}", f"select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='{fn}')", True)
    # Key triggers
    for tg in ['ledger_no_delete','audit_logs_no_delete','verification_decisions_no_mutate','security_events_no_mutate']:
        check(f"trigger:{tg}", f"select exists(select 1 from pg_trigger where tgname='{tg}' and not tgisinternal)", True)
    # RLS enabled
    for t in ['profiles','bookings','payment_attempts','financial_ledger_entries','audit_logs','verification_cases','properties','refunds']:
        check(f"rls:{t}", f"select relrowsecurity from pg_class where relname='{t}'", True)
    # FORCE RLS on audit_logs
    check("audit_logs_force_rls", "select relforcerowsecurity from pg_class where relname='audit_logs'", True)
    # All SECURITY DEFINER functions pin search_path
    check("all_secdef_pinned",
      "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and p.prokind='f' and pg_get_functiondef(p.oid) not like '%SET search_path%'",
      0)
    # All triggers enabled
    check("all_triggers_enabled",
      "select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal and not tgenabled in ('O','A')",
      0)
    # All FKs valid
    check("all_fks_valid",
      "select count(*) from pg_constraint con join pg_class cl on cl.oid=con.conrelid join pg_namespace n on n.oid=cl.relnamespace where n.nspname='public' and con.contype='f' and not con.convalidated",
      0)
    # All indexes valid
    check("all_indexes_valid",
      "select count(*) from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not i.indisvalid",
      0)
    # Extensions
    for ext in ['uuid-ossp','pgcrypto','btree_gist']:
        check(f"ext:{ext}", f"select exists(select 1 from pg_extension where extname='{ext}')", True)
    # Storage policies
    cur.execute("select count(*) from pg_policies where schemaname='storage'")
    storage_pols = cur.fetchone()[0]
    if storage_pols >= 15:
        passed += 1
    else:
        failed += 1
        print(f"  [FAIL] storage_policies: {storage_pols} (expected >= 15)")
    conn.close()
    print(f"  Schema verification: {passed} PASS / {failed} FAIL")
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
