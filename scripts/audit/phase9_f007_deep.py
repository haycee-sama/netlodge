#!/usr/bin/env python3
"""Phase 9 Workstream A — F-007 deeper investigation.
Confirms the orphan entries predate the current allocate_booking_finances,
checks whether the booking has a booking_financial_allocations row, audits ALL
ledger transactions for similar anomalies, and inspects the
booking_financial_allocations idempotency guard.
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); conn.autocommit = True
cur = conn.cursor()
out = {}
BOOKING_ID = 'f5317136-454b-4b98-8a83-9944256f81bd'

# 1. Does the booking have a booking_financial_allocations row?
cur.execute("select booking_id, transaction_id, total_kobo, created_at from booking_financial_allocations where booking_id=%s", (BOOKING_ID,))
r = cur.fetchone()
out["has_allocation_row"] = r
print(f"=== booking_financial_allocations for {BOOKING_ID} ===")
print(f"  {r if r else 'NONE — allocate_booking_finances never completed for this booking'}")

# 2. Booking status + cost breakdown
cur.execute("select id, status, student_id, created_at from bookings where id=%s", (BOOKING_ID,))
b = cur.fetchone()
out["booking"] = b
print(f"\n=== Booking ===")
print(f"  id={b[0]} status={b[1]} student={b[2]} created={b[3]}")

cur.execute("select booking_id, total_kobo, rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo from booking_cost_breakdowns where booking_id=%s", (BOOKING_ID,))
c = cur.fetchone()
out["cost_breakdown"] = c
print(f"\n=== Cost breakdown ===")
if c:
    print(f"  total={c[1]} rent={c[2]} service_fee={c[3]} finding_fee={c[4]} legal_fee={c[5]} caution_fee={c[6]}")
else:
    print("  NONE")

# 3. Successful payment for the booking
cur.execute("select id, amount_kobo, status, provider_verified_at, reconciliation_status from payment_attempts where booking_id=%s and status='success' order by provider_verified_at desc", (BOOKING_ID,))
p = cur.fetchone()
out["success_payment"] = p
print(f"\n=== Successful payment ===")
print(f"  {p if p else 'NONE'}")

# 4. Audit ALL ledger transactions for imbalance (not just the booking)
cur.execute("""
  select transaction_id, currency,
         sum(debit_kobo) as debits, sum(credit_kobo) as credits,
         sum(debit_kobo) - sum(credit_kobo) as imbalance,
         count(*) as lines,
         array_agg(booking_id order by id) as booking_ids,
         min(created_at) as first_entry,
         max(created_at) as last_entry
  from financial_ledger_entries
  group by transaction_id, currency
  having sum(debit_kobo) <> sum(credit_kobo)
  order by first_entry
""")
unbalanced = cur.fetchall()
out["all_unbalanced_transactions"] = unbalanced
print(f"\n=== ALL unbalanced ledger transactions ({len(unbalanced)}) ===")
for r in unbalanced:
    print(f"  txn={r[0]} cur={r[1]} debits={r[2]} credits={r[3]} imbalance={r[4]} lines={r[5]} bookings={r[6]} first={r[7]} last={r[8]}")

# 5. Total transaction count (context)
cur.execute("select count(distinct transaction_id), count(*) from financial_ledger_entries")
t = cur.fetchone()
out["totals"] = {"distinct_transactions": t[0], "total_entries": t[1]}
print(f"\n=== Totals ===")
print(f"  Distinct transactions: {t[0]}, Total entries: {t[1]}")
print(f"  Unbalanced: {len(unbalanced)} ({len(unbalanced)*100//max(t[0],1)}% of transactions)")

# 6. Are the orphan entries' transaction_ids referenced anywhere (booking_financial_allocations)?
if unbalanced:
    for u in unbalanced:
        txn = u[0]
        cur.execute("select booking_id, transaction_id from booking_financial_allocations where transaction_id=%s", (txn,))
        a = cur.fetchone()
        print(f"\n  txn {txn[:8]} in booking_financial_allocations? {a if a else 'NO (orphan — no allocation row references it)'}")

# 7. The idempotency guard in allocate_booking_finances: it checks
# booking_financial_allocations and returns early if an allocation exists.
# Confirm the guard column/constraint
cur.execute("""
  select column_name, is_nullable, column_default
  from information_schema.columns
  where table_name='booking_financial_allocations' and column_name in ('booking_id','transaction_id')
  order by ordinal_position
""")
print(f"\n=== booking_financial_allocations key columns ===")
for r in cur.fetchall(): print(f"  {r[0]}: nullable={r[1]} default={r[2]}")
cur.execute("""
  select conname, pg_get_constraintdef(oid) from pg_constraint
  where conrelid='public.booking_financial_allocations'::regclass and contype='u'
""")
print(f"  Unique constraints:")
for r in cur.fetchall(): print(f"    {r[0]}: {r[1]}")

conn.close()

import os
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase9_f007_deep.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase9_f007_deep.json")
