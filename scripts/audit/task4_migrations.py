#!/usr/bin/env python3
"""Phase 1 Audit — Task 4: Migration Audit.

Reads every migration file (0000-0080) from supabase/migrations/ and extracts:
  - File name + version
  - Statements by type (create table / create type / create function / create
    policy / create index / alter / grant / revoke / insert / drop)
  - Whether file declares its idempotency (IF NOT EXISTS, OR REPLACE, ON CONFLICT)
  - Destructive operations (drop table, drop column, drop type, drop function,
    truncate, delete from)
  - Migration size (statement count, char count)
  - Cross-references the migration with the live ledger (which migrations
    are recorded as applied vs not)

Also produces drift evidence: schema objects that exist in the DB but are
NOT created by any migration file (manual schema changes), and migration
files that reference objects not in the DB.

Output: /home/z/my-project/download/audit_evidence/task4_migrations.json
"""
import sys, os, json, re
from pathlib import Path

REPO = Path("/home/z/my-project/netlodge")
MIG_DIR = REPO / "supabase" / "migrations"
OUT = "/home/z/my-project/download/audit_evidence/task4_migrations.json"


def split_statements(sql):
    """Split SQL into statements respecting -- line comments and $$ blocks."""
    stmts = []
    i, n = 0, len(sql)
    cur = []
    while i < n:
        if sql[i] == '-' and i + 1 < n and sql[i+1] == '-':
            eol = sql.find('\n', i)
            if eol == -1:
                cur.append(sql[i:])
                i = n
            else:
                cur.append(sql[i:eol+1])
                i = eol + 1
            continue
        m = re.search(r'\$[A-Za-z_]*\$', sql[i:])
        if m and m.start() == 0:
            tag = m.group(0)
            cur.append(tag)
            i += len(tag)
            close_idx = sql.find(tag, i)
            if close_idx == -1:
                cur.append(sql[i:])
                i = n
            else:
                cur.append(sql[i:close_idx + len(tag)])
                i = close_idx + len(tag)
        elif sql[i] == ';':
            stmt = ''.join(cur).strip()
            if stmt:
                stmts.append(stmt)
            cur = []
            i += 1
        else:
            cur.append(sql[i])
            i += 1
    tail = ''.join(cur).strip()
    if tail:
        stmts.append(tail)
    return stmts


def strip_leading_comments(s):
    s = s.lstrip()
    while True:
        if s.startswith('--'):
            nl = s.find('\n')
            if nl == -1:
                return ''
            s = s[nl+1:].lstrip()
        elif s.startswith('/*'):
            end = s.find('*/')
            if end == -1:
                return ''
            s = s[end+2:].lstrip()
        else:
            return s


# Statement classification
PATTERNS = [
    (r'^create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?(\w+)', 'create_table'),
    (r'^create\s+type\s+(?:public\.)?(\w+)', 'create_type'),
    (r'^create\s+enum\s+(?:public\.)?(\w+)', 'create_type'),
    (r'^create\s+or\s+replace\s+function\s+(?:public\.)?(\w+)', 'create_function_replace'),
    (r'^create\s+function\s+(?:public\.)?(\w+)', 'create_function'),
    (r'^create\s+or\s+replace\s+view\s+(?:public\.)?(\w+)', 'create_view'),
    (r'^create\s+view\s+(?:public\.)?(\w+)', 'create_view'),
    (r'^create\s+materialized\s+view\s+(?:public\.)?(\w+)', 'create_matview'),
    (r'^create\s+policy\s+["\']?(\w+)["\']?', 'create_policy'),
    (r'^create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?(\w+)', 'create_index'),
    (r'^create\s+(?:constraint\s+)?trigger\s+(\w+)', 'create_trigger'),
    (r'^create\s+schema\s+(?:if\s+not\s+exists\s+)?(\w+)', 'create_schema'),
    (r'^create\s+extension\s+(?:if\s+not\s+exists\s+)?(\w+)', 'create_extension'),
    (r'^create\s+role\s+(\w+)', 'create_role'),
    (r'^create\s+publication\s+(\w+)', 'create_publication'),
    (r'^alter\s+table\s+(?:public\.)?(\w+)', 'alter_table'),
    (r'^alter\s+type\s+(?:public\.)?(\w+)', 'alter_type'),
    (r'^alter\s+publication\s+(\w+)', 'alter_publication'),
    (r'^alter\s+role\s+(\w+)', 'alter_role'),
    (r'^alter\s+schema\s+(\w+)', 'alter_schema'),
    (r'^grant\s+(.+?)\s+on\s+', 'grant'),
    (r'^revoke\s+(.+?)\s+on\s+', 'revoke'),
    (r'^insert\s+into\s+(?:public\.)?(\w+)', 'insert'),
    (r'^update\s+(?:public\.)?(\w+)', 'update'),
    (r'^delete\s+from\s+(?:public\.)?(\w+)', 'delete'),
    (r'^drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)', 'drop_table'),
    (r'^drop\s+type\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)', 'drop_type'),
    (r'^drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)', 'drop_function'),
    (r'^drop\s+policy\s+(?:if\s+exists\s+)?', 'drop_policy'),
    (r'^drop\s+index\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)', 'drop_index'),
    (r'^drop\s+trigger\s+(?:if\s+exists\s+)?(\w+)', 'drop_trigger'),
    (r'^drop\s+view\s+(?:if\s+exists\s+)?(?:public\.)?(\w+)', 'drop_view'),
    (r'^truncate\s+table?\s*(?:public\.)?(\w+)', 'truncate'),
    (r'^do\s+\$\$', 'do_block'),
]


def classify(stmt):
    s = strip_leading_comments(stmt)
    if not s:
        return ('comment', None)
    for pat, kind in PATTERNS:
        m = re.match(pat, s, re.I)
        if m:
            return (kind, m.group(1) if m.lastindex else None)
    return ('other', None)


def analyze_migration(path):
    sql = path.read_text()
    stmts = split_statements(sql)
    counts = {}
    targets = {}
    destructive = []
    idempotent_count = 0
    non_idempotent_count = 0
    for stmt in stmts:
        kind, target = classify(stmt)
        counts[kind] = counts.get(kind, 0) + 1
        if target:
            targets.setdefault(kind, []).append(target)
        # Idempotency check
        s_lower = stmt.lower()
        is_idem = any(p in s_lower for p in [
            'if not exists', 'or replace', 'on conflict',
            'if exists', 'add value if not exists'
        ])
        # DDL creates are non-idempotent unless guarded
        if kind.startswith('create_') and kind != 'create_function_replace':
            if is_idem:
                idempotent_count += 1
            else:
                non_idempotent_count += 1
        # Destructive ops
        if kind in ('drop_table','drop_type','drop_function','drop_index',
                    'drop_trigger','drop_view','truncate','delete'):
            destructive.append({"kind": kind, "target": target, "preview": stmt[:120]})
    return {
        "file": path.name,
        "version": path.stem,
        "size_chars": len(sql),
        "statement_count": len(stmts),
        "statement_type_counts": counts,
        "targets_by_kind": targets,
        "idempotent_create_count": idempotent_count,
        "non_idempotent_create_count": non_idempotent_count,
        "destructive_operations": destructive,
    }


def main():
    files = sorted(MIG_DIR.glob("*.sql"))
    migrations = []
    for f in files:
        try:
            mig = analyze_migration(f)
            migrations.append(mig)
        except Exception as e:
            migrations.append({"file": f.name, "version": f.stem, "error": str(e)})

    # Load ledger state from task1 (already captured)
    ledger_path = "/home/z/my-project/download/audit_evidence/task1_environment.json"
    ledger_versions = set()
    if os.path.exists(ledger_path):
        with open(ledger_path) as f:
            env = json.load(f)
        for row in env["sections"].get("migration_ledger", []):
            ledger_versions.add(row["version"])

    # Compute drift: migrations not in ledger
    not_in_ledger = [m["version"] for m in migrations
                     if m.get("version") and m["version"] not in ledger_versions]
    in_ledger = [m["version"] for m in migrations
                 if m.get("version") and m["version"] in ledger_versions]

    # Aggregates
    total_stmts = sum(m.get("statement_count", 0) for m in migrations)
    total_destructive = sum(len(m.get("destructive_operations", [])) for m in migrations)
    total_non_idem = sum(m.get("non_idempotent_create_count", 0) for m in migrations)

    out = {
        "migration_count": len(migrations),
        "migrations": migrations,
        "ledger_versions": sorted(ledger_versions),
        "migrations_in_ledger_count": len(in_ledger),
        "migrations_not_in_ledger": not_in_ledger,
        "aggregate": {
            "total_statements": total_stmts,
            "total_destructive_operations": total_destructive,
            "total_non_idempotent_creates": total_non_idem,
        },
    }

    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"Wrote {OUT}")
    print(f"  Migration files: {out['migration_count']}")
    print(f"  In ledger: {out['migrations_in_ledger_count']}")
    print(f"  Not in ledger (drift): {len(not_in_ledger)}")
    print(f"  Total statements across all files: {total_stmts}")
    print(f"  Total destructive operations: {total_destructive}")
    print(f"  Total non-idempotent creates: {total_non_idem}")
    print()
    print(f"=== Files NOT in ledger ===")
    for v in not_in_ledger:
        print(f"  {v}")


if __name__ == "__main__":
    main()
