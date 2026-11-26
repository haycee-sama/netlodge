#!/usr/bin/env python3
"""Diagnose state drift: for each migration 0054-0080, check whether its
primary created object already exists in the DB.

This is a READ-ONLY diagnostic. It does not modify the DB or the ledger.
Output: per-migration status (EXISTS / MISSING / NO-CREATE-STMT).
"""
import sys, os, re, glob
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

MIG_DIR = os.path.abspath(os.path.join(
    os.path.dirname(__file__), "..", "..", "supabase", "migrations"))

CREATE_RE = re.compile(
    r'create\s+(?:or\s+replace\s+)?(type|table|function)\s+(?:public\.)?(\w+)',
    re.IGNORECASE)

def created_objects(sql):
    """Return list of (kind, name) for all create type/table/function."""
    return [(m.group(1).lower(), m.group(2).lower()) for m in CREATE_RE.finditer(sql)]

def object_exists(cur, kind, name):
    if kind == 'type':
        cur.execute(
            "select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace "
            "where t.typname=%s and n.nspname='public'", (name,))
    elif kind == 'table':
        cur.execute(
            "select 1 from pg_tables where tablename=%s and schemaname='public'",
            (name,))
    elif kind == 'function':
        cur.execute(
            "select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
            "where p.proname=%s and n.nspname='public'", (name,))
    else:
        return False
    return cur.fetchone() is not None

def main():
    conn = db_connect.connect()
    cur = conn.cursor()

    files = sorted(glob.glob(os.path.join(MIG_DIR, "*.sql")))
    targets = [f for f in files if '0054' <= os.path.basename(f)[:4] <= '0080']

    print(f"{'Migration':<55} {'Objects':>8} {'Exist':>6} {'Status':<10}")
    print("-" * 85)

    fully_exist = []
    partially_exist = []
    none_exist = []
    no_create = []
    in_ledger = []

    for path in targets:
        version = os.path.splitext(os.path.basename(path))[0]
        sql = open(path).read()

        # already in ledger?
        cur.execute(
            "select 1 from supabase_migrations.schema_migrations where version=%s",
            (version,))
        if cur.fetchone():
            in_ledger.append(version)
            print(f"{version:<55} {'-':>8} {'-':>6} IN-LEDGER")
            continue

        objs = created_objects(sql)
        if not objs:
            no_create.append(version)
            print(f"{version:<55} {0:>8} {0:>6} NO-CREATE")
            continue

        existing = sum(1 for k, n in objs if object_exists(cur, k, n))
        total = len(objs)
        status = "EXISTS" if existing == total else ("MISSING" if existing == 0 else "PARTIAL")
        print(f"{version:<55} {total:>8} {existing:>6} {status}")

        if status == "EXISTS":
            fully_exist.append(version)
        elif status == "PARTIAL":
            partially_exist.append((version, total, existing))
        else:
            none_exist.append(version)

    print("-" * 85)
    print(f"\nSummary:")
    print(f"  Already in ledger:    {len(in_ledger)} ({', '.join(in_ledger)})")
    print(f"  Fully exist (drift):  {len(fully_exist)}")
    print(f"  Partially exist:      {len(partially_exist)}")
    print(f"  Not applied at all:   {len(none_exist)} ({', '.join(none_exist)})")
    print(f"  No create stmts:      {len(no_create)} ({', '.join(no_create)})")

    if partially_exist:
        print(f"\n  PARTIAL migrations (some objects exist, some don't):")
        for v, t, e in partially_exist:
            print(f"    {v}: {e}/{t} objects exist")

    conn.close()

if __name__ == "__main__":
    main()
