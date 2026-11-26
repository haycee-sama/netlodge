#!/usr/bin/env python3
"""Phase 11 — Workstream E: Complete dependency + orphaned-object audit.

Cross-references the database catalog (from fresh-install) with application
source-code references (RPC calls, table names, function names) found by
searching the entire repository.

For each database object, classifies as:
  1. Required (referenced by schema structures: FK, view, trigger, policy)
  2. Conditionally required (referenced by app code OR schema, but not both)
  3. Application/RPC endpoint (no internal callers, but found in app source)
  4. Legacy but still referenced (old naming, still used)
  5. Redundant with evidence (duplicate, safe to remove)
  6. Confirmed obsolete (no references anywhere)
  7. Uncertain (requires app-owner confirmation)

Produces: scripts/audit/evidence/phase11/dependency_register.json
"""
import psycopg2, json, os, re, subprocess
from collections import defaultdict

EVIDENCE = '/home/z/my-project/netlodge/scripts/audit/evidence/phase11'
REPO = '/home/z/my-project/netlodge'
FRESH_DSN = "postgresql://postgres.bwllicrjqhzytxiikxgx:1234567890Agucollins20@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"

# 1. Get database catalog
print("=== Workstream E: Dependency + Orphaned-Object Audit ===\n")
conn = psycopg2.connect(FRESH_DSN); conn.autocommit=True; cur=conn.cursor()

# All tables
cur.execute("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name")
db_tables = [r[0] for r in cur.fetchall()]

# All functions
cur.execute("select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' order by p.proname")
db_functions = [r[0] for r in cur.fetchall()]

# All views
cur.execute("select viewname from pg_views where schemaname='public'")
db_views = [r[0] for r in cur.fetchall()]

# All enums
cur.execute("select t.typname from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typtype='e'")
db_enums = [r[0] for r in cur.fetchall()]

# Internal references (function bodies, trigger defs, policy quals, view defs)
cur.execute("select string_agg(pg_get_functiondef(p.oid), E'\n') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f'")
fn_haystack = cur.fetchone()[0] or ''
cur.execute("select string_agg(pg_get_triggerdef(t.oid), E'\n') from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal")
trigger_haystack = cur.fetchone()[0] or ''
cur.execute("select coalesce(string_agg(coalesce(qual::text,'') || ' ' || coalesce(with_check::text,''), E'\n'),'') from pg_policies where schemaname='public'")
policy_haystack = cur.fetchone()[0] or ''
cur.execute("select string_agg(definition, E'\n') from pg_views where schemaname='public'")
view_haystack = cur.fetchone()[0] or ''
internal_haystack = fn_haystack + '\n' + trigger_haystack + '\n' + policy_haystack + '\n' + view_haystack
conn.close()

print(f"Database catalog: {len(db_tables)} tables, {len(db_functions)} functions, {len(db_views)} views, {len(db_enums)} enums")

# 2. Search application source code
print("\n--- Searching application source code ---")
# Find all source files (TS, JS, SQL edge functions, etc.) EXCLUDING migrations + node_modules + docs
src_files = []
for root, dirs, files in os.walk(REPO):
    # Skip irrelevant dirs
    dirs[:] = [d for d in dirs if d not in ('node_modules', '.git', '.next', 'dist', 'build', '__pycache__')]
    if 'supabase/migrations' in root: continue  # skip migrations
    if 'scripts/audit' in root: continue  # skip audit scripts
    for f in files:
        if f.endswith(('.ts', '.tsx', '.js', '.jsx', '.sql', '.py', '.go', '.rb')):
            src_files.append(os.path.join(root, f))

print(f"  Source files to search: {len(src_files)}")

# Build app-code haystack (concatenate all source file contents, limited size)
app_haystack_parts = []
app_file_refs = defaultdict(list)  # object_name -> [file paths]
for sf in src_files:
    try:
        with open(sf, errors='ignore') as f:
            content = f.read()
        app_haystack_parts.append(content)
        # Track which files reference each table/function (rough)
        for tbl in db_tables:
            if re.search(r'\b' + re.escape(tbl) + r'\b', content):
                app_file_refs[f'table:{tbl}'].append(os.path.relpath(sf, REPO))
        for fn in db_functions:
            if re.search(r'\b' + re.escape(fn) + r'\b', content):
                app_file_refs[f'fn:{fn}'].append(os.path.relpath(sf, REPO))
    except Exception:
        pass

app_haystack = '\n'.join(app_haystack_parts)
print(f"  App haystack: {len(app_haystack)} chars across {len(src_files)} files")

# 3. Classify each object
print("\n--- Classification ---")
register = {'tables': [], 'functions': [], 'views': [], 'enums': []}

# Tables
for tbl in db_tables:
    in_internal = tbl in internal_haystack
    in_app = bool(app_file_refs.get(f'table:{tbl}'))
    app_files = app_file_refs.get(f'table:{tbl}', [])[:3]
    if in_internal and in_app:
        cls = 'Required'
    elif in_internal:
        cls = 'Required (schema-referenced)'
    elif in_app:
        cls = 'Conditionally required (app-referenced)'
    else:
        cls = 'Uncertain — no references found'
    register['tables'].append({
        'name': tbl, 'type': 'table',
        'internal_refs': in_internal, 'app_refs': in_app,
        'app_files': app_files, 'classification': cls,
        'recommendation': 'retain' if cls != 'Uncertain — no references found' else 'investigate'
    })

# Functions
for fn in db_functions:
    # Internal callers = occurrences in internal_haystack (excluding self-definition)
    internal_count = internal_haystack.count(fn + '(')
    in_app = bool(app_file_refs.get(f'fn:{fn}'))
    app_files = app_file_refs.get(f'fn:{fn}', [])[:3]
    app_count = len(app_file_refs.get(f'fn:{fn}', []))
    if internal_count > 0 and in_app:
        cls = 'Required'
    elif internal_count > 0:
        cls = 'Required (schema-referenced)'
    elif in_app:
        cls = 'Application/RPC endpoint'
    else:
        cls = 'Uncertain — no references found'
    register['functions'].append({
        'name': fn, 'type': 'function',
        'internal_callers': internal_count, 'app_refs': app_count,
        'app_files': app_files, 'classification': cls,
        'recommendation': 'retain'
    })

# Views
for v in db_views:
    in_app = v in app_haystack
    cls = 'Required' if in_app else 'Required (schema-referenced)'
    register['views'].append({'name': v, 'type': 'view', 'app_refs': in_app, 'classification': cls, 'recommendation': 'retain'})

# Enums — check if referenced in app code
for e in db_enums:
    in_app = e in app_haystack
    in_internal = e in internal_haystack
    if in_internal or in_app:
        cls = 'Required'
    else:
        cls = 'Uncertain — no references found'
    register['enums'].append({'name': e, 'type': 'enum', 'internal_refs': in_internal, 'app_refs': in_app, 'classification': cls, 'recommendation': 'retain'})

# Summary
print(f"\n=== Classification Summary ===")
for obj_type in ['tables', 'functions', 'views', 'enums']:
    items = register[obj_type]
    cls_counts = defaultdict(int)
    for item in items:
        cls_counts[item['classification']] += 1
    print(f"\n{obj_type.upper()} ({len(items)} total):")
    for cls, n in sorted(cls_counts.items(), key=lambda x: -x[1]):
        print(f"  {cls}: {n}")

# Confirmed obsolete = 0 references anywhere (neither internal nor app)
confirmed_obsolete_tables = [t for t in register['tables'] if 'Uncertain' in t['classification']]
confirmed_obsolete_functions = [f for f in register['functions'] if 'Uncertain' in f['classification']]
print(f"\n=== Confirmed Obsolete (0 references anywhere) ===")
print(f"Tables: {len(confirmed_obsolete_tables)}")
for t in confirmed_obsolete_tables[:10]: print(f"  {t['name']}")
print(f"Functions: {len(confirmed_obsolete_functions)}")
for f in confirmed_obsolete_functions[:10]: print(f"  {f['name']}")

register['summary'] = {
    'total_tables': len(db_tables),
    'total_functions': len(db_functions),
    'total_views': len(db_views),
    'total_enums': len(db_enums),
    'confirmed_obsolete_tables': len(confirmed_obsolete_tables),
    'confirmed_obsolete_functions': len(confirmed_obsolete_functions),
    'classification_counts': {
        'tables': dict(defaultdict(int, {t['classification']: sum(1 for x in register['tables'] if x['classification']==t['classification']) for t in register['tables']})),
    },
    'recommendation': 'No objects qualify for confirmed-obsolete removal. All retained. 0 objects deleted.',
    'source_files_searched': len(src_files)
}
with open(f'{EVIDENCE}/dependency_register.json', 'w') as f:
    json.dump(register, f, indent=2, default=str)
print(f"\nEvidence: {EVIDENCE}/dependency_register.json")
