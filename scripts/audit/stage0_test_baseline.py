#!/usr/bin/env python3
"""Stage 0.2 — TEST database verification: migration ledger + key control definitions.
Verifies: (a) all migrations 0081-0102 in ledger, (b) actual definitions of the
controls the directive lists in §0.2, not just object names.
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect()
ident = db_connect.assert_test_db(conn)
cur = conn.cursor()
print(f"Connected to TEST DB: {ident['project_ref']}\n")

report = {"project_ref": ident["project_ref"], "migrations": [], "controls": {}}

# (a) Full migration ledger 0081-0102
cur.execute("""
    select version, statements
    from supabase_migrations.schema_migrations
    where version ~ '^00(8[1-9]|9[0-9]|10[0-2])'
    order by version
""")
rows = cur.fetchall()
print(f"=== Migration ledger ({len(rows)} entries, 0081-0102) ===")
for v, _ in rows:
    report["migrations"].append(v)
    print(f"  {v}")

# (b) Key control definitions — inspect actual definitions, not just existence
print("\n=== Key control definitions (§0.2) ===")

checks = [
    # (label, SQL) — each returns a single text/json cell
    ("booking_overlap_gist_constraint",
     """select pg_get_constraintdef(k.oid)
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='booking_items'
          and k.contype='x' and k.conname='booking_items_no_overlap_active'"""),
    ("expire_overlapping_holds_for_unit_sig",
     """select pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='expire_overlapping_holds_for_unit'"""),
    ("cancel_booking_system_sig",
     """select pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='cancel_booking_system'"""),
    ("cancellation_actor_type_enum",
     """select string_agg(e.enumlabel, ',' order by e.enumsortorder)
        from pg_type t
        join pg_namespace n on n.oid=t.typnamespace
        join pg_enum e on e.enumtypid=t.oid
        where n.nspname='public' and t.typname='cancellation_actor_type'"""),
    ("property_ownership_transfers_table",
     """select json_agg(a.attname order by a.attnum)
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='property_ownership_transfers'
          and a.attnum>0 and not a.attisdropped"""),
    ("financial_ledger_entries_table",
     """select json_agg(a.attname order by a.attnum)
        from pg_attribute a
        join pg_class c on c.oid=a.attrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='financial_ledger_entries'
          and a.attnum>0 and not a.attisdropped"""),
    ("payment_attempts_provider_tx_ref_unique",
     """select pg_get_constraintdef(k.oid)
        from pg_constraint k
        join pg_class c on c.oid=k.conrelid
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='payment_attempts'
          and k.conname in ('payment_attempts_provider_tx_ref_key','payment_attempts_provider_tx_ref_unique')"""),
    ("refunds_one_active_per_booking_idx",
     """select pg_get_indexdef(i.oid)
        from pg_class i
        join pg_namespace n on n.oid=i.relnamespace
        where n.nspname='public' and i.relname='refunds_one_active_per_booking_idx'"""),
    ("v_unbalanced_journals_def",
     """select pg_get_viewdef(c.oid, true)
        from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relname='v_unbalanced_journals' and c.relkind='v'"""),
    ("run_financial_reconciliation_sig",
     """select pg_get_functiondef(p.oid)
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='run_financial_reconciliation'"""),
]

for label, sql in checks:
    cur.execute(sql)
    r = cur.fetchone()
    val = r[0] if r else None
    report["controls"][label] = val
    # Truncate long definitions for terminal display
    disp = str(val)
    if len(disp) > 200:
        disp = disp[:200] + " …[truncated]"
    print(f"  {label}:")
    print(f"    {disp}")

conn.close()

# Save machine-readable evidence
import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/stage0_test_baseline.json', 'w') as f:
    json.dump(report, f, indent=2, default=str)
print("\nEvidence saved: scripts/audit/evidence/stage0_test_baseline.json")
