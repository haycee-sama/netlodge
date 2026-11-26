#!/usr/bin/env python3
"""Phase 5 §7b — Inspect key financial function bodies to identify gaps."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

conn = db_connect.connect()
cur = conn.cursor()

# Inspect the most critical financial functions for gap analysis
functions = [
    'create_payment_attempt',
    'process_verified_payment',
    'record_payment_failure',
    'allocate_booking_finances',
    'approve_refund_request',
    'request_payout',
    'approve_payout_request',
    'get_user_balance',
    'prevent_ledger_modification',
]
for fname in functions:
    cur.execute("""
        select pg_get_functiondef(p.oid), pg_get_function_identity_arguments(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname=%s
        order by p.oid
    """, (fname,))
    rows = cur.fetchall()
    for r in rows:
        body = r[0]
        print(f'\n{"="*70}')
        print(f'=== {fname}({r[1]}) — {len(body)} chars ===')
        print(f'{"="*70}')
        # Print first 2000 chars to keep output manageable
        print(body[:2000])
        if len(body) > 2000:
            print(f'\n... [{len(body)-2000} more chars truncated]')
conn.close()
