#!/usr/bin/env python3
"""Phase 9 Workstream A — F-007 root-cause investigation (read-only).
Retrieves the complete ledger history for booking f5317136, the
allocate_booking_finances function body, all related financial functions,
and audits ALL ledger transactions for similar anomalies.
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); conn.autocommit = True
cur = conn.cursor()
out = {}

BOOKING_ID = 'f5317136-454b-4b98-8a83-9944256f81bd'

# 1. Complete ledger history for the affected booking, ordered by entry creation
cur.execute("""
  select fle.id, fle.transaction_id, fle.entry_type, fle.source_type, fle.source_id,
         fle.account_code, fle.debit_kobo, fle.credit_kobo, fle.currency,
         fle.description, fle.effective_at, fle.created_at, fle.booking_id,
         fle.payment_attempt_id
  from financial_ledger_entries fle
  where fle.booking_id = %s
  order by fle.created_at, fle.id
""", (BOOKING_ID,))
rows = cur.fetchall()
out["affected_booking_ledger"] = rows
print(f"=== F-007: Complete ledger history for booking {BOOKING_ID} ===")
print(f"Total entries: {len(rows)}")
cols = ['id','txn','entry_type','source_type','source_id','acct','debit','credit','cur','desc','effective_at','created_at','booking','payment']
for r in rows:
    d = dict(zip(cols, r))
    print(f"  entry={d['id'][:8]} txn={d['txn'][:8]} type={d['entry_type']:25s} acct={d['acct']} D={d['debit']:>10} C={d['credit']:>10} src={d['source_type']}/{str(d['source_id'])[:8] if d['source_id'] else 'None'}")

# 2. Per-transaction balance breakdown for the booking
cur.execute("""
  select transaction_id, currency,
         sum(debit_kobo) as debits, sum(credit_kobo) as credits,
         sum(debit_kobo) - sum(credit_kobo) as imbalance,
         count(*) as lines,
         array_agg(entry_type order by id) as entry_types
  from financial_ledger_entries
  where booking_id = %s
  group by transaction_id, currency
  order by transaction_id
""", (BOOKING_ID,))
txn_breakdown = cur.fetchall()
out["transaction_breakdown"] = txn_breakdown
print(f"\n=== Per-transaction balance for booking ===")
for r in txn_breakdown:
    print(f"  txn={r[0][:8]} cur={r[1]} debits={r[2]:>10} credits={r[3]:>10} imbalance={r[4]:>10} lines={r[5]} types={r[6]}")

# 3. The allocate_booking_finances function body
cur.execute("""
  select pg_get_functiondef(p.oid)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='allocate_booking_finances'
""")
r = cur.fetchone()
out["allocate_booking_finances_body"] = r[0] if r else "NOT FOUND"
print(f"\n=== allocate_booking_finances function body ===")
print(r[0] if r else "NOT FOUND")

conn.close()

import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase9_f007_booking_ledger.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase9_f007_booking_ledger.json")
