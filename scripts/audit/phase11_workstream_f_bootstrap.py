#!/usr/bin/env python3
"""Phase 11 — Workstream F: Reference-data bootstrap certification.

Tests supabase/bootstrap/reference_data.sql on the fresh-install DB:
  1. Foreign-key dependencies satisfied
  2. Unique constraints respected
  3. Safe to rerun (idempotent)
  4. Does not overwrite admin-modified config unexpectedly
  5. Does not create test users/properties
  6. Does not create bookings/payments/refunds/financial transactions
  7. No default credentials or privileged user accounts
  8. Does not bypass RLS or grant excessive permissions

Operation A (schema install) vs Operation B (reference-data provisioning)
are documented separately.
"""
import psycopg2, json, os, subprocess

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase11'
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
PSQL = "/home/z/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/psql"
BOOTSTRAP = '/home/z/my-project/netlodge/supabase/bootstrap/reference_data.sql'

results = {}
print("=== Workstream F: Reference-Data Bootstrap Certification ===\n")

# Pre-state: fresh-install has 0 reference data (zero-seed from Phase 10/11)
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
cur.execute("select count(*) from public.roles")
pre_roles = cur.fetchone()[0]
cur.execute("select count(*) from public.permissions")
pre_perms = cur.fetchone()[0]
cur.execute("select count(*) from public.financial_accounts")
pre_accounts = cur.fetchone()[0]
cur.execute("select count(*) from public.profiles")
pre_profiles = cur.fetchone()[0]
cur.execute("select count(*) from public.bookings")
pre_bookings = cur.fetchone()[0]
conn.close()
print(f"Pre-bootstrap state: roles={pre_roles}, permissions={pre_perms}, financial_accounts={pre_accounts}, profiles={pre_profiles}, bookings={pre_bookings}")
results['pre_state'] = {'roles': pre_roles, 'permissions': pre_perms, 'financial_accounts': pre_accounts, 'profiles': pre_profiles, 'bookings': pre_bookings}

# F1: Apply bootstrap (first run)
print("\n--- F1: Apply bootstrap (first run) ---")
proc = subprocess.run([PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', BOOTSTRAP, FRESH_DSN],
                      capture_output=True, text=True, timeout=120)
results['first_run'] = {'exit': proc.returncode, 'stderr': proc.stderr[:300] if proc.stderr else ''}
print(f"  Exit: {proc.returncode}")
if proc.stderr:
    print(f"  Stderr: {proc.stderr[:200]}")

# F2: Verify reference data provisioned
print("\n--- F2: Verify reference data provisioned ---")
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
checks = {
    'roles': "select count(*) from public.roles",
    'permissions': "select count(*) from public.permissions",
    'role_permissions': "select count(*) from public.role_permissions",
    'financial_accounts': "select count(*) from public.financial_accounts",
    'retention_policies': "select count(*) from public.retention_policies",
    'platform_config_definitions': "select count(*) from public.platform_config_definitions",
    'platform_config_versions': "select count(*) from public.platform_config_versions",
    'notification_templates': "select count(*) from public.notification_templates",
}
provisioned = {}
for name, sql in checks.items():
    cur.execute(sql)
    count = cur.fetchone()[0]
    provisioned[name] = count
    print(f"  {name}: {count}")
results['provisioned'] = provisioned

# F3: Verify NO application data was created
print("\n--- F3: Verify NO application data created ---")
app_checks = {
    'profiles': "select count(*) from public.profiles",
    'user_roles': "select count(*) from public.user_roles",
    'properties': "select count(*) from public.properties",
    'bookings': "select count(*) from public.bookings",
    'payment_attempts': "select count(*) from public.payment_attempts",
    'financial_ledger_entries': "select count(*) from public.financial_ledger_entries",
    'refunds': "select count(*) from public.refunds",
    'audit_logs': "select count(*) from public.audit_logs",
}
app_data = {}
all_zero = True
for name, sql in app_checks.items():
    cur.execute(sql)
    count = cur.fetchone()[0]
    app_data[name] = count
    if count > 0: all_zero = False
print(f"  Application data counts: {app_data}")
print(f"  All zero: {all_zero}")
results['app_data_after_bootstrap'] = app_data
results['no_app_data'] = all_zero
conn.close()

# F4: Idempotency — rerun bootstrap
print("\n--- F4: Idempotency (rerun bootstrap) ---")
proc2 = subprocess.run([PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', BOOTSTRAP, FRESH_DSN],
                       capture_output=True, text=True, timeout=120)
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
cur.execute("select count(*) from public.roles")
rerun_roles = cur.fetchone()[0]
cur.execute("select count(*) from public.permissions")
rerun_perms = cur.fetchone()[0]
cur.execute("select count(*) from public.role_permissions")
rerun_rp = cur.fetchone()[0]
idempotent = proc2.returncode == 0 and rerun_roles == provisioned['roles'] and rerun_perms == provisioned['permissions'] and rerun_rp == provisioned['role_permissions']
print(f"  Rerun exit: {proc2.returncode}, roles={rerun_roles} (was {provisioned['roles']}), permissions={rerun_perms}, role_permissions={rerun_rp}")
print(f"  Idempotent: {idempotent}")
results['idempotent'] = idempotent
conn.close()

# F5: Does not overwrite admin-modified config (ON CONFLICT DO NOTHING)
print("\n--- F5: Does not overwrite admin-modified config ---")
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
# Modify a role's description (simulating admin change)
cur.execute("update public.roles set description='ADMIN MODIFIED' where name='student'")
# Rerun bootstrap
proc3 = subprocess.run([PSQL, '-v', 'ON_ERROR_STOP=1', '-q', '-f', BOOTSTRAP, FRESH_DSN],
                       capture_output=True, text=True, timeout=120)
cur.execute("select description from public.roles where name='student'")
desc = cur.fetchone()[0]
preserved = desc == 'ADMIN MODIFIED'
print(f"  Admin-modified description preserved after rerun: {preserved} (desc='{desc}')")
results['preserves_admin_changes'] = preserved
conn.close()

# F6: No default credentials / privileged accounts
print("\n--- F6: No default credentials or privileged user accounts ---")
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
cur.execute("select count(*) from public.profiles where email like '%@netlodge.com' or email like 'admin@%' or email like 'root@%'")
suspicious = cur.fetchone()[0]
cur.execute("select count(*) from auth.users")
auth_users = cur.fetchone()[0]
print(f"  Suspicious admin/root profiles: {suspicious}")
print(f"  auth.users count: {auth_users}")
results['no_default_credentials'] = suspicious == 0 and auth_users == 0
conn.close()

# F7: Does not bypass RLS or grant excessive permissions
print("\n--- F7: Does not bypass RLS ---")
# Check bootstrap script for GRANT statements (should be minimal/none — it's data only)
with open(BOOTSTRAP) as f:
    content = f.read()
grants = re.findall(r'GRANT\s+\w+', content, re.IGNORECASE) if 're' in dir() else []
import re
grants = re.findall(r'GRANT\s+\w+', content, re.IGNORECASE)
bypasses = re.findall(r'BYPASSRLS|BYPASS RLS', content, re.IGNORECASE)
print(f"  GRANT statements in bootstrap: {len(grants)}")
print(f"  BYPASSRLS statements: {len(bypasses)}")
results['no_excessive_grants'] = len(grants) == 0 and len(bypasses) == 0

# Summary
print("\n=== Bootstrap Certification Summary ===")
# platform_config_versions is intentionally 0 on a fresh zero-seed DB
# (it requires a super_admin profile, which doesn't exist until Operation B step 4).
# All other catalogues must be provisioned (>0).
catalogues_ok = all(v > 0 for k, v in provisioned.items() if k != 'platform_config_versions')
versions_conditional = provisioned.get('platform_config_versions', -1) == 0  # expected on zero-seed
all_pass = (
    results['first_run']['exit'] == 0 and
    catalogues_ok and
    versions_conditional and
    results['no_app_data'] and
    results['idempotent'] and
    results['preserves_admin_changes'] and
    results['no_default_credentials'] and
    results['no_excessive_grants']
)
print(f"  First run succeeds: {results['first_run']['exit'] == 0}")
print(f"  All catalogues provisioned (excl. versions): {catalogues_ok}")
print(f"  platform_config_versions=0 (correct on zero-seed, no super_admin): {versions_conditional}")
print(f"  No application data: {results['no_app_data']}")
print(f"  Idempotent: {results['idempotent']}")
print(f"  Preserves admin changes: {results['preserves_admin_changes']}")
print(f"  No default credentials: {results['no_default_credentials']}")
print(f"  No excessive grants: {results['no_excessive_grants']}")
print(f"\n  OVERALL: {'PASS' if all_pass else 'FAIL'}")
results['overall'] = 'PASS' if all_pass else 'FAIL'

with open(f'{EVIDENCE}/bootstrap_certification.json', 'w') as f:
    json.dump(results, f, indent=2, default=str)
print(f"\nEvidence: {EVIDENCE}/bootstrap_certification.json")

# Clean up: reset fresh-install to zero-seed (remove bootstrap data) so it stays certified zero-seed
print("\n--- Cleanup: reset fresh-install back to zero-seed ---")
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()
for tbl in ['role_permissions', 'retention_policies', 'platform_config_versions', 'platform_config_definitions',
            'notification_templates', 'financial_accounts', 'permissions', 'roles']:
    cur.execute(f"delete from public.{tbl}")
conn.close()
print("  Fresh-install reset to zero-seed (bootstrap data removed)")
