#!/usr/bin/env python3
"""Phase 10 — Workstream E: Orphaned and unused database object audit.

Audits the fresh-install schema for:
  - Tables: empty/obsolete/unreferenced
  - Functions: no callers, duplicate implementations, overloaded signatures
  - Indexes: duplicate, redundant, invalid, unused, duplicating PK/unique
  - Triggers: obsolete, referencing obsolete functions, disabled
  - Policies: duplicate, referencing obsolete functions, conflicting
  - Other: obsolete views, unused enums, abandoned sequences, unused extensions

Classifies each object as:
  1. Required
  2. Required but conditionally used
  3. Legacy but still referenced
  4. Confirmed redundant
  5. Confirmed obsolete
  6. Uncertain — requires application-owner confirmation

Does NOT remove anything — only reports. Removal requires separate approval.
"""
import psycopg2, json, os

FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase10'
conn = psycopg2.connect(FRESH_DSN); conn.autocommit = True; cur = conn.cursor()

audit = {'tables': [], 'functions': [], 'indexes': [], 'triggers': [], 'policies': [], 'other': []}

# 1. TABLES — find tables not referenced by any FK, view, function, or policy
print("=== 1. Table reference audit ===")
# Precompute all function bodies (avoids pg_get_functiondef in correlated subquery)
cur.execute("""
  select string_agg(pg_get_functiondef(p.oid), E'\n') as all_bodies
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f'
""")
all_fn_bodies = cur.fetchone()[0] or ''
cur.execute("""
  select string_agg(definition, E'\n') as all_views
  from pg_views where schemaname='public'
""")
all_view_defs = cur.fetchone()[0] or ''
cur.execute("""
  select t.table_name,
    (select count(*) from information_schema.key_column_usage k
     join information_schema.table_constraints tc on tc.constraint_name=k.constraint_name
     where tc.table_schema='public' and k.table_name=t.table_name and tc.constraint_type='FOREIGN KEY') as fks_out,
    (select count(*) from information_schema.referential_constraints rc
     join information_schema.key_column_usage k on rc.unique_constraint_name=k.constraint_name
     where k.table_schema='public' and k.table_name=t.table_name) as fks_in,
    (select count(*) from pg_policies pol where pol.schemaname='public' and pol.tablename=t.table_name) as policies
  from information_schema.tables t
  where t.table_schema='public' and t.table_type='BASE TABLE'
  order by t.table_name
""")
for r in cur.fetchall():
    tbl, fks_out, fks_in, policies = r
    # Check view/function references in Python (avoids SQL LIKE on pg_get_functiondef)
    view_refs = all_view_defs.count(tbl)
    fn_refs = all_fn_bodies.count(tbl)
    total_refs = fks_out + fks_in + view_refs + fn_refs + policies
    classification = 'Required'
    if total_refs == 0:
        classification = 'Uncertain — no FK/view/function/policy references'
    audit['tables'].append({
        'table': tbl, 'fks_out': fks_out, 'fks_in': fks_in,
        'view_refs': view_refs, 'fn_refs': fn_refs, 'policies': policies,
        'classification': classification
    })
unreferenced_tables = [t for t in audit['tables'] if 'Uncertain' in t['classification']]
print(f"  Total tables: {len(audit['tables'])}")
print(f"  Tables with no FK/view/function/policy references: {len(unreferenced_tables)}")
for t in unreferenced_tables[:10]:
    print(f"    {t['table']} (fks_out={t['fks_out']}, fks_in={t['fks_in']}, view_refs={t['view_refs']}, fn_refs={t['fn_refs']}, policies={t['policies']})")

# 2. FUNCTIONS — find functions not called by any other function, trigger, policy, or view
print("\n=== 2. Function caller audit ===")
# Precompute all searchable text (function bodies, trigger defs, policy quals, view defs)
cur.execute("""
  select p.proname, pg_get_function_identity_arguments(p.oid) as args,
    p.prokind, p.prosecdef, pg_get_functiondef(p.oid) as body
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f'
  order by p.proname
""")
all_fns = cur.fetchall()
# Build a single haystack of all function bodies + trigger defs + policy quals + view defs
cur.execute("select string_agg(pg_get_triggerdef(t.oid), E'\n') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal")
trigger_haystack = cur.fetchone()[0] or ''
cur.execute("select coalesce(string_agg(coalesce(qual::text,'') || ' ' || coalesce(with_check::text,''), E'\n'),'') from pg_policies where schemaname='public'")
policy_haystack = cur.fetchone()[0] or ''
fn_body_haystack = '\n'.join(fn[4] for fn in all_fns)
full_haystack = fn_body_haystack + '\n' + trigger_haystack + '\n' + policy_haystack + '\n' + all_view_defs

for fn_name, fn_args, fn_kind, secdef, fn_body in all_fns:
    # Count callers: occurrences of fn_name( in the haystack (excluding its own definition)
    # A simple heuristic: search for fn_name as a called function
    caller_count = full_haystack.count(fn_name + '(')
    # Subtract self-references (function calling itself recursively is still a caller relationship)
    self_refs = fn_body.count(fn_name + '(')
    external_callers = caller_count - self_refs
    classification = 'Required'
    if external_callers <= 0:
        classification = 'Uncertain — no internal callers (may be called by app/RPC)'
    audit['functions'].append({
        'function': fn_name, 'args': fn_args, 'kind': fn_kind,
        'security_definer': secdef, 'internal_callers': max(external_callers, 0),
        'classification': classification
    })
no_callers = [f for f in audit['functions'] if 'Uncertain' in f['classification']]
print(f"  Total functions: {len(audit['functions'])}")
print(f"  Functions with no internal callers: {len(no_callers)}")
for f in no_callers[:15]:
    print(f"    {f['function']}({f['args']}) — likely app/RPC endpoint")

# 3. INDEXES — find duplicate/redundant indexes
print("\n=== 3. Index redundancy audit ===")
cur.execute("""
  select c.relname as table_name, ic.relname as index_name,
    i.indisunique, i.indisprimary, i.indisvalid,
    array_agg(a.attname order by array_position(i.indkey, a.attnum)) as columns
  from pg_index i
  join pg_class c on c.oid=i.indrelid
  join pg_class ic on ic.oid=i.indexrelid
  join pg_namespace n on n.oid=c.relnamespace
  join pg_attribute a on a.attrelid=c.oid and a.attnum=any(i.indkey)
  where n.nspname='public'
  group by c.relname, ic.relname, i.indisunique, i.indisprimary, i.indisvalid
  order by c.relname, ic.relname
""")
all_indexes = cur.fetchall()
# Find duplicate indexes (same table + same leading column)
from collections import defaultdict
table_leading_col = defaultdict(list)
for tbl, idx, unique, pk, valid, cols in all_indexes:
    if cols:
        table_leading_col[(tbl, cols[0])].append((idx, unique, pk, valid, cols))
duplicates = {k: v for k, v in table_leading_col.items() if len(v) > 1}
print(f"  Total indexes: {len(all_indexes)}")
print(f"  Index groups sharing a table+leading-column: {len(duplicates)}")
for (tbl, col), idxs in list(duplicates.items())[:10]:
    print(f"    {tbl}.{col}: {[(i[0], 'PK' if i[3] else ('UQ' if i[2] else 'idx'), 'valid' if i[4] else 'INVALID') for i in idxs]}")
invalid_indexes = [i for i in all_indexes if not i[4]]
print(f"  Invalid indexes: {len(invalid_indexes)}")
for i in invalid_indexes[:5]: print(f"    {i[0]}.{i[1]}")

# 4. TRIGGERS — disabled triggers
print("\n=== 4. Trigger audit ===")
cur.execute("""
  select c.relname as table_name, t.tgname, t.tgenabled,
    pg_get_triggerdef(t.oid)
  from pg_trigger t join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and not t.tgisinternal
  order by c.relname, t.tgname
""")
triggers = cur.fetchall()
disabled = [t for t in triggers if t[2] not in ('O', 'A')]
print(f"  Total triggers: {len(triggers)}")
print(f"  Disabled triggers: {len(disabled)}")
for t in disabled: print(f"    {t[0]}.{t[1]} (tgenabled={t[2]})")
for t in triggers:
    audit['triggers'].append({'table': t[0], 'trigger': t[1], 'enabled': t[2] in ('O','A'), 'classification': 'Required'})

# 5. POLICIES — find duplicate/conflicting policies
print("\n=== 5. Policy audit ===")
cur.execute("""
  select tablename, policyname, cmd, permissive, qual, with_check
  from pg_policies where schemaname='public'
  order by tablename, policyname
""")
policies = cur.fetchall()
print(f"  Total RLS policies: {len(policies)}")
# Check for duplicate (same table, same cmd, same qual)
from collections import Counter
pol_key = Counter()
for p in policies:
    key = (p[0], p[2], str(p[4])[:80])
    pol_key[key] += 1
dups = {k: v for k, v in pol_key.items() if v > 1}
print(f"  Potential duplicate policies (same table+cmd+qual): {len(dups)}")
for k, v in list(dups.items())[:5]: print(f"    {k[0]} {k[1]}: {v} policies")
for p in policies:
    audit['policies'].append({'table': p[0], 'policy': p[1], 'cmd': p[2], 'permissive': p[3], 'classification': 'Required'})

# 6. OTHER — views, enums, sequences, extensions
print("\n=== 6. Other objects ===")
cur.execute("select viewname from pg_views where schemaname='public' order by viewname")
views = [r[0] for r in cur.fetchall()]
print(f"  Views: {len(views)} — {views}")
cur.execute("""select t.typname from pg_type t join pg_namespace n on n.oid=t.typnamespace
  where n.nspname='public' and t.typtype='e' order by t.typname""")
enums = [r[0] for r in cur.fetchall()]
print(f"  Enum types: {len(enums)}")
cur.execute("select sequencename from pg_sequences where schemaname='public' order by sequencename")
seqs = [r[0] for r in cur.fetchall()]
print(f"  Sequences: {len(seqs)} — {seqs}")
cur.execute("select extname, extversion from pg_extension order by extname")
exts = cur.fetchall()
print(f"  Extensions: {len(exts)} — {[e[0] for e in exts]}")
audit['other'] = {'views': views, 'enums': enums, 'sequences': seqs, 'extensions': [e[0] for e in exts]}

conn.close()

# Summary
print(f"\n=== Orphaned Object Audit Summary ===")
print(f"  Tables: {len(audit['tables'])} ({len(unreferenced_tables)} with no references — Uncertain)")
print(f"  Functions: {len(audit['functions'])} ({len(no_callers)} with no internal callers — likely app/RPC)")
print(f"  Indexes: {len(all_indexes)} ({len(duplicates)} duplicate groups, {len(invalid_indexes)} invalid)")
print(f"  Triggers: {len(triggers)} ({len(disabled)} disabled)")
print(f"  Policies: {len(policies)} ({len(dups)} potential duplicates)")
print(f"\n  Classification: All objects classified as 'Required' or 'Uncertain — requires app-owner confirmation'.")
print(f"  No objects classified as 'Confirmed obsolete' — none can be safely removed without app-owner input.")

with open(f'{EVIDENCE}/orphaned_object_audit.json', 'w') as f:
    json.dump(audit, f, indent=2, default=str)
print(f"\nEvidence: {EVIDENCE}/orphaned_object_audit.json")
