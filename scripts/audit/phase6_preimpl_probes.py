#!/usr/bin/env python3
"""Phase 6 pre-implementation probes: capture exact function bodies + data state
needed to write migrations 0103-0106 correctly."""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
out = {}

# 1. Full body of approve_verification_case_atomic (to modify in 0103)
cur.execute("""select pg_get_functiondef(p.oid) from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='approve_verification_case_atomic'""")
out['approve_fn'] = cur.fetchone()[0]

# 2. Full body of resubmit_verification_case (to understand overwrite behavior)
cur.execute("""select pg_get_functiondef(p.oid) from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='resubmit_verification_case'""")
out['resubmit_fn'] = cur.fetchone()[0]

# 3. Full body of submit_verification_case
cur.execute("""select pg_get_functiondef(p.oid) from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='submit_verification_case'""")
out['submit_fn'] = cur.fetchone()[0]

# 4. All triggers currently on verification_cases / verification_decisions
cur.execute("""select t.tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t
  join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('verification_cases','verification_decisions')
    and not t.tgisinternal""")
out['existing_triggers'] = [r[0] for r in cur.fetchall()]

# 5. Current grants on audit_logs (to plan REVOKE)
cur.execute("""select grantee, privilege_type
  from information_schema.role_table_grants
  where table_schema='public' and table_name='audit_logs'
  order by grantee, privilege_type""")
out['audit_logs_grants'] = cur.fetchall()

# 6. properties.verification_status actual stored values
cur.execute("""select verification_status, count(*) from properties group by verification_status order by 2 desc""")
out['properties_verification_status_values'] = cur.fetchall()

# 7. Existing enum values for verification_status / verification_decision (re-confirm)
for t in ['verification_status','verification_decision','verification_entity_type','verification_evidence_type']:
    cur.execute("""select e.enumlabel from pg_type ty
      join pg_enum e on e.enumtypid=ty.oid
      join pg_namespace n on n.oid=ty.typnamespace
      where n.nspname='public' and ty.typname=%s order by e.enumsortorder""", (t,))
    out[f'enum_{t}'] = [r[0] for r in cur.fetchall()]

# 8. All columns of verification_cases + verification_decisions (exact types/nullability)
for tbl in ['verification_cases','verification_decisions']:
    cur.execute("""select column_name, data_type, udt_name, is_nullable, column_default
      from information_schema.columns
      where table_schema='public' and table_name=%s order by ordinal_position""", (tbl,))
    out[f'cols_{tbl}'] = cur.fetchall()

# 9. Existing RLS policies on verification_cases / verification_decisions
cur.execute("""select tablename, policyname, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and tablename in ('verification_cases','verification_decisions')
  order by tablename, policyname""")
out['verification_policies'] = cur.fetchall()

# 10. Does a security_events table already exist? (double-check)
cur.execute("""select count(*) from information_schema.tables
  where table_schema='public' and table_name='security_events'""")
out['security_events_exists'] = cur.fetchone()[0]

# 11. Existing rollback files for 0099-0102 (to confirm rollback pattern + numbering)
import os
out['migration_files_latest'] = sorted(os.listdir('/home/z/my-project/netlodge/supabase/migrations'))[-10:]

conn.close()

with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase6_preimpl_probes.json','w') as f:
    json.dump(out, f, indent=2, default=str)

# Print the most important bits
print("=== approve_verification_case_atomic body ===")
print(out['approve_fn'][:4000])
print("\n=== resubmit_verification_case body ===")
print(out['resubmit_fn'][:3000])
print("\n=== existing triggers on verification tables ===", out['existing_triggers'])
print("=== audit_logs grants ===")
for g in out['audit_logs_grants']: print(f"  {g[0]}: {g[1]}")
print("=== properties.verification_status values ===", out['properties_verification_status_values'])
print("=== enum verification_status ===", out['enum_verification_status'])
print("=== enum verification_decision ===", out['enum_verification_decision'])
print("=== security_events exists? ===", out['security_events_exists'])
print("=== latest migration files ===", out['migration_files_latest'])
print("\nFull evidence: scripts/audit/evidence/phase6_preimpl_probes.json")
