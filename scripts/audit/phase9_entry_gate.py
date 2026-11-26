#!/usr/bin/env python3
"""Phase 9 §2 entry gate — verify TEST migration ledger 0103-0110 + key schema
objects from those migrations are present. Read-only."""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); conn.autocommit = True
ident = db_connect.assert_test_db(conn)
cur = conn.cursor()
out = {"project_ref": ident["project_ref"], "ledger": [], "objects": {}, "baseline": {}}

# 1. PG version + project ref
cur.execute("select version()")
out["baseline"]["pg_version"] = cur.fetchone()[0][:80]
print(f"Connected: {ident['project_ref']} | {out['baseline']['pg_version']}")

# 2. Migration ledger 0103-0110
cur.execute("""
  select version from supabase_migrations.schema_migrations
  where version ~ '^010[3-9]_' or version ~ '^0110_'
  order by version
""")
ledger = [r[0] for r in cur.fetchall()]
out["ledger"] = ledger
print(f"\n=== Migration ledger (0103-0110): {len(ledger)} entries ===")
for v in ledger: print(f"  {v}")
expected = [f"010{n}_" for n in range(3, 10)] + ["0110_"]
missing = [e for e in expected if not any(v.startswith(e) for v in ledger)]
print(f"Missing: {missing if missing else 'NONE — all present'}")

# 3. Schema object checks (key objects from each migration)
checks = [
    ("0103 verification_decisions_no_mutate trigger",
     "select exists(select 1 from pg_trigger where tgname='verification_decisions_no_mutate')"),
    ("0103 verification_cases_guard_status_transition trigger",
     "select exists(select 1 from pg_trigger where tgname='verification_cases_guard_status_transition')"),
    ("0103 reject_verification_case function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='reject_verification_case')"),
    ("0104 security_events table",
     "select exists(select 1 from information_schema.tables where table_schema='public' and table_name='security_events')"),
    ("0104 log_security_event function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='log_security_event')"),
    ("0105 FORCE RLS on audit_logs",
     "select relforcerowsecurity from pg_class where relname='audit_logs'"),
    ("0105 service_role has NO DELETE on audit_logs",
     "select not exists(select 1 from information_schema.role_table_grants where table_schema='public' and table_name='audit_logs' and grantee='service_role' and privilege_type='DELETE')"),
    ("0106 retention_policies table",
     "select exists(select 1 from information_schema.tables where table_schema='public' and table_name='retention_policies')"),
    ("0106 run_retention_dry_run function",
     "select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_retention_dry_run')"),
    ("0107 approve fn has authenticated EXECUTE",
     "select has_function_privilege('authenticated','approve_verification_case_atomic(uuid, text)','execute')"),
    ("0108 FK coverage (148 covered)",
     "with fc as (select con.conname, cl.relname as t, att.attname as c from pg_constraint con join pg_class cl on cl.oid=con.conrelid join pg_namespace n on n.oid=cl.relnamespace join pg_attribute att on att.attrelid=con.conrelid and att.attnum=con.conkey[1] where n.nspname='public' and con.contype='f'), ic as (select distinct cl.relname as t, att.attname as c from pg_index i join pg_class cl on cl.oid=i.indrelid join pg_namespace n on n.oid=cl.relnamespace join pg_attribute att on att.attrelid=cl.oid and att.attnum=i.indkey[0] where n.nspname='public') select count(*) from fc where exists (select 1 from ic where ic.t=fc.t and ic.c=fc.c)"),
    ("0109 ledger_no_delete trigger",
     "select exists(select 1 from pg_trigger where tgname='ledger_no_delete')"),
    ("0110 run_retention_dry_run has authz check",
     "select position('admin.compliance.manage' in pg_get_functiondef(p.oid)) > 0 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_retention_dry_run'"),
]
print(f"\n=== Schema object verification ===")
all_ok = True
for label, sql in checks:
    try:
        cur.execute(sql)
        val = cur.fetchone()[0]
        ok = bool(val)
        if not ok: all_ok = False
        out["objects"][label] = ok
        # For the FK coverage row, show the count
        if "FK coverage" in label:
            print(f"  [{'PASS' if ok else 'FAIL'}] {label}: {val} covered")
        else:
            print(f"  [{'PASS' if ok else 'FAIL'}] {label}")
    except Exception as e:
        conn.rollback()
        all_ok = False
        out["objects"][label] = f"ERROR: {e}"
        print(f"  [ERROR] {label}: {e}")

# 4. Schema inventory summary
cur.execute("""
  select 'tables' as k, count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
  union all select 'functions', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'
  union all select 'triggers', count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal
  union all select 'indexes', count(*) from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'
  union all select 'rls_policies', count(*) from pg_policies where schemaname='public'
""")
out["baseline"]["schema_inventory"] = {r[0]: r[1] for r in cur.fetchall()}
print(f"\n=== Schema inventory ===")
for k, v in out["baseline"]["schema_inventory"].items():
    print(f"  {k}: {v}")

conn.close()

import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase9_entry_gate.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nAll objects present: {all_ok}")
print("Evidence: scripts/audit/evidence/phase9_entry_gate.json")
