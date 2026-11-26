#!/usr/bin/env python3
"""Phase 4 — Full create_booking + cancel_booking + process_verified_payment bodies."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

conn = db_connect.connect()
cur = conn.cursor()

for fname in ['create_booking', 'cancel_booking', 'process_verified_payment',
              'landlord_check_in', 'landlord_check_out']:
    cur.execute("""
        select pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname=%s
        order by p.oid
    """, (fname,))
    for r in cur.fetchall():
        body = r[0]
        print(f'\n{"="*70}')
        print(f'=== {fname} ({len(body)} chars) ===')
        print(f'{"="*70}')
        # Print body in chunks if long
        if len(body) > 4500:
            print(body[:4500])
            print(f'\n... [{len(body)-4500} more chars truncated]')
        else:
            print(body)
conn.close()
