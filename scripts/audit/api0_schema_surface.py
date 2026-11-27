#!/usr/bin/env python3
"""API-0: Derive database schema surface from migration files (read-only).
Extracts tables, views, materialized views, functions (RPCs), enums, and triggers
from supabase/migrations/*.sql without touching any database."""
import os, re, json
from collections import defaultdict

MIGRATIONS = '/home/z/my-project/netlodge/supabase/migrations'
OUT = '/home/z/my-project/netlodge/scripts/audit/api0_schema_surface.json'

tables, views, matviews, functions, enums, triggers = set(), set(), set(), set(), set(), set()
table_deps = defaultdict(set)  # table -> set of migration files that touch it

for f in sorted(os.listdir(MIGRATIONS)):
    if not f.endswith('.sql'): continue
    if 'rollback' in f.lower(): continue
    if f.startswith('phase2_') or f.startswith('phase3_'): continue
    path = os.path.join(MIGRATIONS, f)
    with open(path, errors='ignore') as fh:
        content = fh.read()
    # Tables (CREATE TABLE [IF NOT EXISTS] public.foo)
    for m in re.finditer(r'CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)', content, re.IGNORECASE):
        tables.add(m.group(1)); table_deps[m.group(1)].add(f)
    # Views
    for m in re.finditer(r'CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:public\.)?([a-z_][a-z0-9_]*)', content, re.IGNORECASE):
        views.add(m.group(1))
    # Materialized views
    for m in re.finditer(r'CREATE\s+MATERIALIZED\s+VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z_][a-z0-9_]*)', content, re.IGNORECASE):
        matviews.add(m.group(1))
    # Functions (CREATE [OR REPLACE] FUNCTION public.foo)
    for m in re.finditer(r'CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_][a-z0-9_]*)', content, re.IGNORECASE):
        functions.add(m.group(1))
    # Enums (CREATE TYPE public.foo AS ENUM)
    for m in re.finditer(r'CREATE\s+TYPE\s+(?:public\.)?([a-z_][a-z0-9_]*)\s+AS\s+ENUM', content, re.IGNORECASE):
        enums.add(m.group(1))
    # Triggers
    for m in re.finditer(r'CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+([a-z_][a-z0-9_]*)', content, re.IGNORECASE):
        triggers.add(m.group(1))

result = {
    'tables': sorted(tables),
    'views': sorted(views),
    'materialized_views': sorted(matviews),
    'functions_rpcs': sorted(functions),
    'enums': sorted(enums),
    'triggers': sorted(triggers),
    'counts': {
        'tables': len(tables), 'views': len(views), 'matviews': len(matviews),
        'functions': len(functions), 'enums': len(enums), 'triggers': len(triggers)
    },
    'table_migration_provenance': {t: sorted(v) for t, v in sorted(table_deps.items())}
}
with open(OUT, 'w') as fh:
    json.dump(result, fh, indent=2)
print(f"Tables: {len(tables)}")
print(f"Views: {len(views)}")
print(f"Materialized views: {len(matviews)}")
print(f"Functions/RPCs: {len(functions)}")
print(f"Enums: {len(enums)}")
print(f"Triggers: {len(triggers)}")
print(f"\nWritten: {OUT}")
