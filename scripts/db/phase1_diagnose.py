#!/usr/bin/env python3
"""Phase 1: Per-migration non-idempotent statement inventory + DB existence check.

For each migration 0054-0078 on origin/main:
  1. Extract every non-idempotent DDL/DML statement (raw CREATE without
     OR REPLACE / IF NOT EXISTS, INSERT without ON CONFLICT, ALTER ...
     ADD COLUMN without IF NOT EXISTS, etc.)
  2. For each such statement, check whether the target object already
     exists in the TEST DB.
  3. Produce a per-migration verdict:
       BACK-FILL        — every non-idempotent target already exists
                          (safe to mark as applied in ledger without
                          re-running SQL)
       APPLY-AS-IS      — no non-idempotent statements at all (migration
                          is fully idempotent: all IF EXISTS / OR REPLACE)
                          OR all non-idempotent targets are missing
                          (safe to apply directly)
       APPLY-WITH-GUARDS — mixed: some targets exist, some don't
                          (must add idempotency guards before applying)
       NEEDS-REVIEW     — has INSERT statements I can't auto-check
                          (would need row-level existence queries)

READ-ONLY: does not modify the DB or the ledger.
"""
import sys, os, re, subprocess
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

BRANCH = "origin/main"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MIG_DIR = os.path.join(REPO_ROOT, "supabase", "migrations")

# ---------------------------------------------------------------------------
# Statement extraction
# ---------------------------------------------------------------------------
# We split the file into top-level statements using a simple state machine
# that respects $$ ... $$ blocks (PostgreSQL dollar-quoting) so CREATE
# FUNCTION bodies with embedded ; are not split prematurely.

def split_statements(sql):
    """Split SQL into top-level statements, respecting $$ ... $$ blocks."""
    stmts = []
    i = 0
    n = len(sql)
    cur = []
    while i < n:
        # Look for dollar-quote tag $$ or $tag$
        m = re.search(r'\$[A-Za-z_]*\$', sql[i:])
        if m and m.start() == 0:
            tag = m.group(0)
            cur.append(tag)
            i += len(tag)
            # Find closing tag
            close_idx = sql.find(tag, i)
            if close_idx == -1:
                # Unterminated; append rest and break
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


# ---------------------------------------------------------------------------
# Classification
# ---------------------------------------------------------------------------
# Each non-idempotent pattern returns (kind, target_name, extra_info) or None.

CREATE_TYPE_RE     = re.compile(r'^create\s+type\s+(?:public\.)?(\w+)', re.I)
CREATE_TABLE_RE    = re.compile(r'^create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?(\w+)', re.I)
CREATE_POLICY_RE   = re.compile(r'^create\s+policy\s+["\']?(\w+)["\']?\s+on\s+(?:public\.)?(\w+)', re.I)
CREATE_FUNCTION_RE = re.compile(r'^create\s+(or\s+replace\s+)?function\s+(?:public\.)?(\w+)', re.I)
CREATE_TRIGGER_RE  = re.compile(r'^create\s+(?:constraint\s+)?trigger\s+(?:if\s+not\s+exists\s+)?(\w+)', re.I)
CREATE_INDEX_RE    = re.compile(r'^create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?(\w+)', re.I)
CREATE_VIEW_RE     = re.compile(r'^create\s+(or\s+replace\s+)?view\s+(?:public\.)?(\w+)', re.I)
INSERT_RE          = re.compile(r'^insert\s+into\s+(?:public\.)?(\w+)', re.I)
ALTER_ADD_COL_RE   = re.compile(r'^alter\s+table\s+(?:public\.)?(\w+)\s+.*?add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(\w+)', re.I | re.S)
ALTER_ADD_VAL_RE   = re.compile(r'^alter\s+type\s+(?:public\.)?(\w+)\s+add\s+value', re.I)


def classify(stmt):
    """Return (kind, target) for non-idempotent statements, or None if idempotent.

    kind is one of: type, table, policy, function, trigger, index, view,
                    insert, add_column, add_enum_value
    target is the object name (or (table, name) tuple for policies/triggers/indexes/columns).
    """
    s = stmt.lstrip()
    # Strip leading comments / whitespace lines
    s = re.sub(r'^--[^\n]*\n', '', s).lstrip()
    s = re.sub(r'^/\*.*?\*/', '', s, flags=re.S).lstrip()
    # Take only the first line for the kind detection
    first_line = s.split('\n', 1)[0]

    # CREATE TYPE — never supports IF NOT EXISTS
    m = CREATE_TYPE_RE.match(s)
    if m:
        return ('type', m.group(1))

    # CREATE TABLE
    m = CREATE_TABLE_RE.match(s)
    if m:
        # If "if not exists" was present, the regex still matched but consumed it
        if not re.search(r'if\s+not\s+exists', m.group(0), re.I):
            return ('table', m.group(1))
        return None

    # CREATE POLICY — never supports IF NOT EXISTS
    m = CREATE_POLICY_RE.match(s)
    if m:
        return ('policy', (m.group(2), m.group(1)))  # (table, policy_name)

    # CREATE FUNCTION
    m = CREATE_FUNCTION_RE.match(s)
    if m:
        if m.group(1):  # "or replace"
            return None
        return ('function', m.group(2))

    # CREATE TRIGGER
    m = CREATE_TRIGGER_RE.match(s)
    if m:
        if not re.search(r'if\s+not\s+exists', m.group(0), re.I):
            return ('trigger', m.group(1))
        return None

    # CREATE INDEX
    m = CREATE_INDEX_RE.match(s)
    if m:
        if not re.search(r'if\s+not\s+exists', m.group(0), re.I):
            return ('index', m.group(1))
        return None

    # CREATE VIEW
    m = CREATE_VIEW_RE.match(s)
    if m:
        if m.group(1):  # "or replace"
            return None
        return ('view', m.group(2))

    # INSERT
    m = INSERT_RE.match(s)
    if m:
        if not re.search(r'on\s+conflict', s, re.I):
            return ('insert', m.group(1))
        return None

    # ALTER TABLE ADD COLUMN
    m = ALTER_ADD_COL_RE.match(s)
    if m:
        if not re.search(r'if\s+not\s+exists', m.group(0), re.I):
            return ('add_column', (m.group(1), m.group(2)))
        return None

    # ALTER TYPE ADD VALUE — idempotent IF "IF NOT EXISTS" is present (PG 12+)
    m = ALTER_ADD_VAL_RE.match(s)
    if m:
        if re.search(r'if\s+not\s+exists', s, re.I):
            return None  # already idempotent
        return ('add_enum_value', m.group(1))

    return None


# ---------------------------------------------------------------------------
# DB existence checks
# ---------------------------------------------------------------------------

def obj_exists(cur, kind, target):
    """Check whether the named object exists in the DB."""
    if kind == 'type':
        cur.execute(
            "select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace "
            "where t.typname=%s and n.nspname='public'", (target,))
    elif kind == 'table':
        cur.execute(
            "select 1 from pg_tables where tablename=%s and schemaname='public'",
            (target,))
    elif kind == 'policy':
        table_name, policy_name = target
        cur.execute(
            "select 1 from pg_policy p "
            "join pg_class c on c.oid=p.polrelid "
            "join pg_namespace n on n.oid=c.relnamespace "
            "where p.polname=%s and c.relname=%s and n.nspname='public'",
            (policy_name, table_name))
    elif kind == 'function':
        cur.execute(
            "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
            "where p.proname=%s and n.nspname='public'", (target,))
    elif kind == 'trigger':
        # pg_trigger.tgname — also catches constraint triggers
        cur.execute(
            "select 1 from pg_trigger t "
            "join pg_class c on c.oid=t.tgrelid "
            "join pg_namespace n on n.oid=c.relnamespace "
            "where t.tgname=%s and n.nspname='public'", (target,))
    elif kind == 'index':
        cur.execute(
            "select 1 from pg_indexes where indexname=%s and schemaname='public'",
            (target,))
    elif kind == 'view':
        cur.execute(
            "select 1 from pg_views where viewname=%s and schemaname='public'",
            (target,))
    elif kind == 'add_column':
        table_name, col_name = target
        cur.execute(
            "select 1 from information_schema.columns "
            "where table_name=%s and column_name=%s and table_schema='public'",
            (table_name, col_name))
    elif kind == 'add_enum_value':
        # We can't easily check whether a specific enum value exists without
        # parsing the enum label out of the ALTER TYPE statement. Treat as
        # NEEDS-REVIEW by returning None (sentinel: "unknown").
        return None
    elif kind == 'insert':
        return None  # NEEDS-REVIEW — can't auto-check row existence
    else:
        return None
    return cur.fetchone() is not None


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def git_show(branch, path):
    result = subprocess.run(
        ["git", "show", f"{branch}:{path}"],
        cwd=REPO_ROOT, capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        raise SystemExit(f"git show {branch}:{path} failed: {result.stderr}")
    return result.stdout


def main():
    conn = db_connect.connect()
    cur = conn.cursor()
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: project_ref={ident['project_ref']}")
    print(f"Reading migrations from: {BRANCH}\n")

    files = sorted(os.listdir(MIG_DIR))
    targets = [f for f in files if '0054' <= f[:4] <= '0078' and f.endswith('.sql')]

    print(f"{'Migration':<55} {'Verdict':<18} {'Detail'}")
    print("=" * 110)

    verdicts = {}

    for fname in targets:
        version = os.path.splitext(fname)[0]
        rel_path = f"supabase/migrations/{fname}"
        sql = git_show(BRANCH, rel_path)

        # Already in ledger?
        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            verdicts[version] = ('IN-LEDGER', 'already applied')
            print(f"{version:<55} {'IN-LEDGER':<18} (already applied)")
            continue

        stmts = split_statements(sql)
        non_idempotent = []
        for stmt in stmts:
            cls = classify(stmt)
            if cls is not None:
                non_idempotent.append(cls)

        if not non_idempotent:
            verdicts[version] = ('APPLY-AS-IS', 'fully idempotent')
            print(f"{version:<55} {'APPLY-AS-IS':<18} (no non-idempotent statements)")
            continue

        # Check each non-idempotent target's existence in DB
        all_exist = True
        none_exist = True
        needs_review = False
        details = []
        for kind, target in non_idempotent:
            if kind in ('insert', 'add_enum_value'):
                needs_review = True
                details.append(f"{kind}:{target}(?)")
                continue
            exists = obj_exists(cur, kind, target)
            if exists is None:
                needs_review = True
                details.append(f"{kind}:{target}(?)")
                continue
            if exists:
                all_exist = False if False else all_exist  # keep all_exist semantics
                # all_exist should stay True only if every check passes
                none_exist = False
                details.append(f"{kind}:{target}✓")
            else:
                all_exist = False
                # none_exist stays True only if every check fails
                details.append(f"{kind}:{target}✗")

        if needs_review:
            verdicts[version] = ('NEEDS-REVIEW', '; '.join(details))
            print(f"{version:<55} {'NEEDS-REVIEW':<18} {len(details)} stmts: {'; '.join(details)[:60]}")
        elif all_exist and not none_exist:
            verdicts[version] = ('BACK-FILL', f"{len(non_idempotent)} targets all exist")
            print(f"{version:<55} {'BACK-FILL':<18} {len(non_idempotent)} targets all exist")
        elif none_exist:
            verdicts[version] = ('APPLY-AS-IS', f"{len(non_idempotent)} targets all missing")
            print(f"{version:<55} {'APPLY-AS-IS':<18} {len(non_idempotent)} targets all missing")
        else:
            verdicts[version] = ('APPLY-WITH-GUARDS', '; '.join(details))
            print(f"{version:<55} {'APPLY-WITH-GUARDS':<18} mixed: {'; '.join(details)[:60]}")

    print("=" * 110)
    # Summary
    counts = {}
    for v, _ in verdicts.values():
        counts[v] = counts.get(v, 0) + 1
    print(f"\nSummary:")
    for k in ['IN-LEDGER', 'BACK-FILL', 'APPLY-AS-IS', 'APPLY-WITH-GUARDS', 'NEEDS-REVIEW']:
        if k in counts:
            print(f"  {k:<22} {counts[k]}")

    conn.close()


if __name__ == "__main__":
    main()
