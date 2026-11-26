#!/usr/bin/env python3
"""Phase 4.1 Part B — Inspect create_booking + expire_hold bodies for fix design."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

conn = db_connect.connect()
cur = conn.cursor()

for fname in ['expire_hold', 'create_booking']:
    cur.execute("""
        select pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname=%s
        order by p.oid
    """, (fname,))
    rows = cur.fetchall()
    if rows:
        body = rows[0][0]
        print(f'\n{"="*70}')
        print(f'=== {fname} ({len(body)} chars) ===')
        print(f'{"="*70}')
        print(body)
conn.close()
