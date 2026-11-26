#!/usr/bin/env python3
"""Re-verify TEST ledger + Phase 4.1/5 post-apply state.
Working directory changed from /home/z/my-project to /home/z/my-project/netlodge,
so the db_connect import path must be absolute.
"""
import sys, os
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect()
ident = db_connect.assert_test_db(conn)
cur = conn.cursor()
print(f"Connected to TEST DB: {ident['project_ref']}\n")

# All migrations 0081-0102
cur.execute("""
    select version from supabase_migrations.schema_migrations
    where version like '008%' or version like '009%' or version like '010%'
    order by version
""")
rows = cur.fetchall()
print(f"=== {len(rows)} migrations in TEST ledger (0081-0102) ===")
for r in rows:
    print(f"  {r[0]}")

# Phase 4.1 + 5 specific verification
print("\n=== Phase 4.1 invariants ===")
cur.execute("select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='expire_overlapping_holds_for_unit'")
print(f"  expire_overlapping_holds_for_unit: {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='cancel_booking_system'")
print(f"  cancel_booking_system: {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='cancellation_actor_type'")
print(f"  cancellation_actor_type enum: {'✓' if cur.fetchone() else '✗'}")

print("\n=== Phase 5 invariants ===")
cur.execute("select 1 from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='refunds' and k.conname='refunds_currency_check'")
print(f"  refunds.currency CHECK (0099): {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_class i where i.relname='refunds_one_active_per_booking_idx'")
print(f"  refunds_one_active_per_booking_idx (0100): {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='payment_attempts' and a.attname='provider_tx_ref'")
print(f"  payment_attempts.provider_tx_ref (0100): {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_financial_reconciliation'")
print(f"  run_financial_reconciliation (0101): {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='v_unbalanced_journals' and c.relkind='v'")
print(f"  v_unbalanced_journals view (0101): {'✓' if cur.fetchone() else '✗'}")
cur.execute("select 1 from pg_class i where i.relname='financial_ledger_entries_reversal_of_idx'")
print(f"  financial_ledger_entries_reversal_of_idx (0102): {'✓' if cur.fetchone() else '✗'}")

conn.close()
print("\n=== Re-verification complete ===")
