#!/usr/bin/env python3
"""Phase 9 Workstream B — F-008 audit of properties.verification_status.
Read-only. Determines:
  - All existing values + null counts
  - Functions/triggers/views that read or write the column
  - Relationship to verification_cases (the authoritative workflow)
  - Whether the column duplicates verification_cases.status
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); conn.autocommit = True
cur = conn.cursor()
out = {}

# 1. Column definition
cur.execute("""
  select column_name, data_type, udt_name, is_nullable, column_default
  from information_schema.columns
  where table_schema='public' and table_name='properties' and column_name='verification_status'
""")
col = cur.fetchone()
out["column_def"] = col
print("=== properties.verification_status column definition ===")
print(f"  {col}")

# 2. All existing values + counts (including NULL)
cur.execute("""
  select coalesce(verification_status, '<NULL>') as val, count(*)
  from properties
  group by 1 order by 2 desc
""")
vals = cur.fetchall()
out["value_distribution"] = vals
print(f"\n=== Value distribution (incl NULL) ===")
for v in vals: print(f"  {v[0]:30s} {v[1]}")

# 3. CHECK constraints on the column (expect none — that's the finding)
cur.execute("""
  select con.conname, pg_get_constraintdef(con.oid)
  from pg_constraint con
  join pg_class cl on cl.oid=con.conrelid
  join pg_namespace n on n.oid=cl.relnamespace
  where n.nspname='public' and cl.relname='properties'
    and con.contype='c'
    and pg_get_constraintdef(con.oid) like '%verification_status%'
""")
checks = cur.fetchall()
out["check_constraints"] = checks
print(f"\n=== CHECK constraints on verification_status: {len(checks)} ===")
for c in checks: print(f"  {c[0]}: {c[1]}")

# 4. Functions that reference verification_status (in their body)
cur.execute("""
  select p.proname, pg_get_function_identity_arguments(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f'
    and pg_get_functiondef(p.oid) like '%verification_status%'
  order by p.proname
""")
fns = cur.fetchall()
out["referencing_functions"] = fns
print(f"\n=== Functions referencing 'verification_status': {len(fns)} ===")
for f in fns: print(f"  {f[0]}({f[1]})")

# 5. Triggers on properties
cur.execute("""
  select t.tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t
  join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='properties' and not t.tgisinternal
""")
trigs = cur.fetchall()
out["triggers"] = [(t[0], t[1][:120]) for t in trigs]
print(f"\n=== Triggers on properties: {len(trigs)} ===")
for t in trigs: print(f"  {t[0]}: {t[1][:120]}")

# 6. Views referencing verification_status
cur.execute("""
  select c.relname, pg_get_viewdef(c.oid, true)
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='v'
    and pg_get_viewdef(c.oid, true) like '%verification_status%'
""")
views = cur.fetchall()
out["referencing_views"] = [(v[0], v[1][:100]) for v in views]
print(f"\n=== Views referencing verification_status: {len(views)} ===")
for v in views: print(f"  {v[0]}: {v[1][:100]}")

# 7. RLS policies on properties that reference verification_status
cur.execute("""
  select policyname, cmd, qual, with_check
  from pg_policies
  where schemaname='public' and tablename='properties'
    and (qual like '%verification_status%' or with_check like '%verification_status%')
""")
pols = cur.fetchall()
out["referencing_policies"] = [(p[0], p[1]) for p in pols]
print(f"\n=== RLS policies referencing verification_status: {len(pols)} ===")
for p in pols: print(f"  {p[0]} ({p[1]})")

# 8. Relationship to verification_cases (authoritative workflow)
cur.execute("""
  select vc.entity_property_id, vc.status as case_status,
         p.verification_status as property_status, p.status as property_listing_status
  from verification_cases vc
  join properties p on p.id = vc.entity_property_id
  where vc.entity_type = 'property'
  order by vc.created_at desc
  limit 10
""")
rel = cur.fetchall()
out["case_vs_property_status"] = rel
print(f"\n=== verification_cases vs properties.verification_status (sample) ===")
for r in rel: print(f"  prop={r[0][:8]} case_status={r[1]} prop_verif_status={r[2]} prop_listing_status={r[3]}")

# 9. Is there a verified_at / verified_by column on properties?
cur.execute("""
  select column_name from information_schema.columns
  where table_schema='public' and table_name='properties'
    and column_name in ('verified_at','verified_by')
""")
vb = cur.fetchall()
out["verified_at_by_columns"] = vb
print(f"\n=== properties has verified_at/verified_by? {vb} ===")

conn.close()

with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase9_f008_audit.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase9_f008_audit.json")
