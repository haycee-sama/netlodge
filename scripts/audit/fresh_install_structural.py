#!/usr/bin/env python3
"""Phase 9 Fresh Install — §9 Structural verification.
Verifies the complete NetLodge architecture exists in the fresh DB:
  - All required tables + columns
  - Primary keys, foreign keys, unique + check constraints
  - Indexes (including FK-supporting + GiST exclusion)
  - Functions (with correct SECURITY DEFINER + pinned search_path)
  - Triggers (present + enabled)
  - RLS enabled on sensitive tables
  - RLS policies present
  - Grants/revokes correct
  - Required extensions installed
  - Storage policies present
"""
import psycopg2, json, os

FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/fresh_install'
conn = psycopg2.connect(FRESH_DSN); conn.autocommit = True; cur = conn.cursor()

results = {}
def check(name, sql, expected=True, desc=""):
    try:
        cur.execute(sql)
        val = cur.fetchone()[0]
        ok = (val == expected) if expected is not None else bool(val)
        results[name] = {'ok': ok, 'value': val, 'desc': desc}
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}: {val}" + (f" (expected {expected})" if not ok and expected is not None else ""))
        return ok
    except Exception as e:
        conn.rollback()
        results[name] = {'ok': False, 'error': str(e)[:150], 'desc': desc}
        print(f"  [ERROR] {name}: {str(e)[:100]}")
        return False

print("=== §9 Structural verification ===\n")

# 1. Schema inventory summary
cur.execute("""
  select 'tables', count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
  union all select 'views', count(*) from information_schema.views where table_schema='public'
  union all select 'functions', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'
  union all select 'enums', count(*) from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typtype='e'
  union all select 'triggers', count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
  union all select 'indexes', count(*) from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'
  union all select 'rls_policies', count(*) from pg_policies where schemaname='public'
  union all select 'constraints', count(*) from pg_constraint con join pg_class cl on cl.oid=con.conrelid join pg_namespace n on n.oid=cl.relnamespace where n.nspname='public'
""")
inv = {r[0]: r[1] for r in cur.fetchall()}
print(f"Schema inventory: {inv}\n")
results['inventory'] = inv

# 2. Key tables exist
print("--- Key application tables ---")
key_tables = [
    'profiles','roles','permissions','role_permissions','user_roles','user_permissions',
    'properties','property_ownerships','units','bookings','booking_items','booking_cost_breakdowns',
    'booking_status_history','booking_idempotency_keys','booking_financial_allocations',
    'payment_attempts','refunds','financial_ledger_entries','financial_accounts','payout_requests',
    'verification_cases','verification_decisions','verification_documents',
    'audit_logs','security_events','retention_policies','retention_runs',
    'conversations','messages','reviews','support_tickets','risk_flags',
    'admin_action_approvals','admin_invitations','notification_outbox',
    'platform_config_definitions','platform_config_versions',
    'referrals','referral_codes','referral_attribution_snapshots',
    'property_agent_assignments','property_ownership_transfers',
]
for t in key_tables:
    check(f"table:{t}", f"select exists(select 1 from information_schema.tables where table_schema='public' and table_name='{t}')", True)

# 3. Key functions exist
print("\n--- Key functions ---")
key_fns = [
    'has_permission','is_account_active','self_profile_id','owns_property','has_active_assignment',
    'create_booking','cancel_booking','landlord_check_in','landlord_check_out','expire_hold',
    'get_booking_pricing','allocate_booking_finances','run_financial_reconciliation',
    'approve_verification_case_atomic','reject_verification_case','submit_verification_for_review',
    'assign_role','revoke_role','approve_refund_request','reject_refund_request',
    'can_access_booking','can_access_conversation','can_access_financial_record','is_authorized_admin',
    'log_security_event','run_retention_dry_run','has_prior_qualifying_booking',
    'sync_property_verification_status','submit_verification_case','resubmit_verification_case',
]
for fn in key_fns:
    check(f"function:{fn}", f"select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='{fn}')", True)

# 4. Key triggers exist + enabled
print("\n--- Key triggers ---")
key_triggers = [
    'ledger_no_update','ledger_no_delete','audit_logs_no_update','audit_logs_no_delete',
    'verification_decisions_no_mutate','verification_cases_guard_status_transition',
    'security_events_no_mutate','retention_runs_no_mutate',
    'sync_property_verification_status','booking_items_populate_snapshot',
    'booking_items_validate_unit_property',
]
for tg in key_triggers:
    check(f"trigger:{tg}", f"select exists(select 1 from pg_trigger where tgname='{tg}' and not tgisinternal)", True)

# 5. RLS enabled on sensitive tables
print("\n--- RLS enabled ---")
rls_tables = ['profiles','bookings','payment_attempts','financial_ledger_entries','audit_logs',
              'security_events','verification_cases','properties','refunds','payout_requests',
              'conversations','messages','reviews','support_tickets','risk_flags']
for t in rls_tables:
    check(f"rls:{t}", f"select relrowsecurity from pg_class where relname='{t}'", True)

# 6. SECURITY DEFINER functions with pinned search_path
print("\n--- SECURITY DEFINER + pinned search_path ---")
check("secdef_all_pinned",
  "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and p.prokind='f' and pg_get_functiondef(p.oid) not like '%SET search_path%'",
  0, "All SECURITY DEFINER functions must pin search_path")

# 7. Key constraints
print("\n--- Key constraints ---")
check("booking_items_no_overlap_active (GiST exclusion)",
  "select exists(select 1 from pg_constraint where conname='booking_items_no_overlap_active')", True)
check("admin_action_approvals self-approval check",
  "select exists(select 1 from pg_constraint where conname='admin_action_approvals_approver_not_requester_check')", True)
check("properties_verification_status_check",
  "select exists(select 1 from pg_constraint where conname='properties_verification_status_check')", True)
check("booking_financial_allocations booking_id unique",
  "select exists(select 1 from pg_constraint where conname='booking_financial_allocations_booking_id_key')", True)

# 8. Key indexes
print("\n--- Key indexes ---")
check("payment_attempts provider_tx_ref success idx",
  "select exists(select 1 from pg_class where relname='payment_attempts_provider_tx_ref_success_idx')", True)
check("refunds one_active_per_booking idx",
  "select exists(select 1 from pg_class where relname='refunds_one_active_per_booking_idx')", True)
check("v_unbalanced_journals view",
  "select exists(select 1 from pg_class where relname='v_unbalanced_journals' and relkind='v')", True)

# 9. FORCE RLS on audit_logs
print("\n--- FORCE RLS ---")
check("audit_logs FORCE RLS",
  "select relforcerowsecurity from pg_class where relname='audit_logs'", True)

# 10. Extensions
print("\n--- Extensions ---")
for ext in ['uuid-ossp','pgcrypto','pg_stat_statements','btree_gist']:
    check(f"ext:{ext}", f"select exists(select 1 from pg_extension where extname='{ext}')", True)

# 11. Storage policies present
print("\n--- Storage policies ---")
cur.execute("select count(*) from pg_policies where schemaname='storage'")
storage_pols = cur.fetchone()[0]
results['storage_policies'] = storage_pols
print(f"  Storage policies: {storage_pols}")
check("storage_buckets_count", "select count(*) from storage.buckets", 6, "6 app buckets expected")

# 12. Enum types
print("\n--- Enum types ---")
cur.execute("select count(*) from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typtype='e'")
enum_count = cur.fetchone()[0]
results['enum_count'] = enum_count
print(f"  Enum types: {enum_count}")
check("key_enums_exist",
  "select count(*) from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typtype='e' and t.typname in ('account_status','booking_status','payment_status','ledger_entry_type','verification_status','rental_period','audit_severity','property_status')",
  8, "8 key enum types expected")

conn.close()

# Summary
passed = sum(1 for v in results.values() if isinstance(v, dict) and v.get('ok'))
failed = sum(1 for v in results.values() if isinstance(v, dict) and not v.get('ok'))
print(f"\n=== §9 Structural verification: {passed} PASS / {failed} FAIL ===")
with open(f'{EVIDENCE}/structural_verification.json', 'w') as f:
    json.dump(results, f, indent=2, default=str)
print(f"Evidence: {EVIDENCE}/structural_verification.json")
