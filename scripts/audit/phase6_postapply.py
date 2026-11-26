#!/usr/bin/env python3
"""Phase 6 post-apply verification: confirm every object created by 0103-0106
exists and behaves as designed. Read-only."""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
results = {}

checks = [
    # 0103
    ("0103 verification_decisions_no_mutate trigger",
     "select exists(select 1 from pg_trigger where tgname='verification_decisions_no_mutate')"),
    ("0103 verification_cases_guard_status_transition trigger",
     "select exists(select 1 from pg_trigger where tgname='verification_cases_guard_status_transition')"),
    ("0103 reject_verification_case function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='reject_verification_case')"),
    ("0103 approve fn writes verification_decisions",
     "select position('verification_decisions' in pg_get_functiondef(p.oid)) > 0 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='approve_verification_case_atomic'"),
    ("0103 reject fn NOT granted to PUBLIC/anon",
     "select not has_function_privilege('public','reject_verification_case(uuid, verification_decision, text)','execute') and not has_function_privilege('anon','reject_verification_case(uuid, verification_decision, text)','execute')"),
    # 0104
    ("0104 security_events table",
     "select exists(select 1 from information_schema.tables where table_schema='public' and table_name='security_events')"),
    ("0104 security_events_no_mutate trigger",
     "select exists(select 1 from pg_trigger where tgname='security_events_no_mutate')"),
    ("0104 log_security_event function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='log_security_event')"),
    ("0104 record_security_event_disposition function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='record_security_event_disposition')"),
    ("0104 security_events RLS enabled",
     "select relrowsecurity from pg_class where relname='security_events'"),
    ("0104 admin.security.read permission registered",
     "select exists(select 1 from public.permissions where code='admin.security.read')"),
    ("0104 admin.security.read granted to risk_admin",
     "select exists(select 1 from public.role_permissions rp join public.roles r on r.id=rp.role_id join public.permissions p on p.id=rp.permission_id where r.name='risk_admin' and p.code='admin.security.read')"),
    # 0105
    ("0105 authenticated has NO UPDATE on audit_logs",
     "select not exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_logs' and grantee='authenticated' and privilege_type='UPDATE')"),
    ("0105 authenticated has NO DELETE on audit_logs",
     "select not exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_logs' and grantee='authenticated' and privilege_type='DELETE')"),
    ("0105 service_role has NO UPDATE on audit_logs",
     "select not exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_logs' and grantee='service_role' and privilege_type='UPDATE')"),
    ("0105 service_role has NO DELETE on audit_logs",
     "select not exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_logs' and grantee='service_role' and privilege_type='DELETE')"),
    ("0105 FORCE RLS on audit_logs",
     "select relforcerowsecurity from pg_class where relname='audit_logs'"),
    ("0105 audit triggers still present",
     "select exists(select 1 from pg_trigger where tgname='audit_logs_no_update') and exists(select 1 from pg_trigger where tgname='audit_logs_no_delete')"),
    ("0105 service_worker has admin.audit.read",
     "select exists(select 1 from public.role_permissions rp join public.roles r on r.id=rp.role_id join public.permissions p on p.id=rp.permission_id where r.name='service_worker' and p.code='admin.audit.read')"),
    # 0106
    ("0106 retention_policies table",
     "select exists(select 1 from information_schema.tables where table_schema='public' and table_name='retention_policies')"),
    ("0106 retention_runs table",
     "select exists(select 1 from information_schema.tables where table_schema='public' and table_name='retention_runs')"),
    ("0106 retention_runs_no_mutate trigger",
     "select exists(select 1 from pg_trigger where tgname='retention_runs_no_mutate')"),
    ("0106 run_retention_dry_run function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_retention_dry_run')"),
    ("0106 retention_policies RLS enabled",
     "select relrowsecurity from pg_class where relname='retention_policies'"),
    ("0106 seeded policy count >= 8",
     "select (count(*) >= 8) from public.retention_policies"),
    ("0106 NO policy has approved_at set (no auto-delete)",
     "select count(*) = 0 from public.retention_policies where approved_at is not null"),
    ("0106 admin.compliance.read permission registered",
     "select exists(select 1 from public.permissions where code='admin.compliance.read')"),
    ("0106 admin.compliance.manage permission registered",
     "select exists(select 1 from public.permissions where code='admin.compliance.manage')"),
    # Ledger
    ("ledger 0103-0106 all recorded",
     "select count(*) = 4 from supabase_migrations.schema_migrations where version ~ '^010[3-6]'"),
]

all_pass = True
for label, sql in checks:
    try:
        cur.execute(sql)
        val = cur.fetchone()[0]
        ok = bool(val)
        if not ok: all_pass = False
        results[label] = ok
        print(f"  [{'PASS' if ok else 'FAIL'}] {label}")
    except Exception as e:
        conn.rollback()
        all_pass = False
        results[label] = f"ERROR: {e}"
        print(f"  [ERROR] {label}: {e}")

conn.close()

with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase6_postapply.json','w') as f:
    json.dump(results, f, indent=2)
print(f"\nAll checks pass: {all_pass}")
