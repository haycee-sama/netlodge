#!/usr/bin/env python3
"""Phase 8 pre-test probe: gather test targets for the security certification suite.
Read-only. Finds:
  - Two landlords with distinct properties (for cross-landlord tests)
  - Existing bookings for cross-user booking tests
  - Payment attempts for duplicate-payment tests
  - Exposed RPC functions (EXECUTE granted to anon/authenticated) for unauthorized-RPC tests
  - Agent assignments in various states (for agent escalation tests)
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
out = {}

# 1. Two landlords with distinct properties + their auth_user_ids
cur.execute("""
  select p.id as profile_id, p.auth_user_id, p.email,
         array_agg(distinct po.property_id) as property_ids
  from profiles p
  join landlord_profiles lp on lp.user_id = p.id
  join property_ownerships po on po.landlord_user_id = p.id
  where p.auth_user_id is not null
  group by p.id, p.auth_user_id, p.email
  having count(distinct po.property_id) >= 1
  limit 4
""")
out["landlords_with_properties"] = cur.fetchall()
print("=== Landlords with properties (for cross-landlord tests) ===")
for r in out["landlords_with_properties"]:
    print(f"  profile={r[0]} auth={r[1]} email={r[2]} props={r[3]}")

# 2. Existing bookings (for cross-user booking tests)
cur.execute("""
  select b.id, b.student_id, b.status,
         (select p.auth_user_id from profiles p where p.id=b.student_id) as student_auth_id
  from bookings b
  where b.student_id is not null
  limit 5
""")
out["bookings"] = cur.fetchall()
print("\n=== Bookings (for cross-user tests) ===")
for r in out["bookings"]:
    print(f"  booking={r[0]} student={r[1]} status={r[2]} student_auth={r[3]}")

# 3. Payment attempts
cur.execute("""
  select pa.id, pa.booking_id, pa.status, pa.amount_kobo, pa.provider_tx_ref,
         (select p.auth_user_id from profiles p
          join bookings b on b.id=pa.booking_id where p.id=b.student_id) as student_auth_id
  from payment_attempts pa
  limit 5
""")
out["payment_attempts"] = cur.fetchall()
print("\n=== Payment attempts (for duplicate-payment tests) ===")
for r in out["payment_attempts"]:
    print(f"  pa={r[0]} booking={r[1]} status={r[2]} amount={r[3]} provider_ref={r[4]} student_auth={r[5]}")

# 4. Exposed RPC functions (EXECUTE granted to anon or authenticated)
cur.execute("""
  select p.proname,
         pg_get_function_identity_arguments(p.oid) as args,
         p.prosecdef,
         has_function_privilege('anon', p.oid::regprocedure::text, 'execute') as anon_exec,
         has_function_privilege('authenticated', p.oid::regprocedure::text, 'execute') as auth_exec,
         has_function_privilege('service_role', p.oid::regprocedure::text, 'execute') as svc_exec
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f'
  order by p.proname
""")
all_fns = cur.fetchall()
# Categorize
anon_exec_fns = [f for f in all_fns if f[3]]
auth_exec_fns = [f for f in all_fns if f[4] and not f[3]]  # auth but not anon
out["function_inventory"] = {
    "total": len(all_fns),
    "anon_executable": len(anon_exec_fns),
    "authenticated_only": len(auth_exec_fns),
    "anon_exec_names": [f[0] for f in anon_exec_fns],
}
print(f"\n=== Function inventory ===")
print(f"  Total public functions: {len(all_fns)}")
print(f"  Anon-executable: {len(anon_exec_fns)}")
print(f"  Authenticated-only (not anon): {len(auth_exec_fns)}")
print(f"  Anon-executable names (sample): {out['function_inventory']['anon_exec_names'][:15]}")

# 5. Agent assignments in various states
cur.execute("""
  select paa.id, paa.agent_user_id, paa.landlord_user_id, paa.property_id, paa.status, paa.scope,
         (select p.auth_user_id from profiles p where p.id=paa.agent_user_id) as agent_auth_id
  from property_agent_assignments paa
  where paa.agent_user_id is not null
  limit 8
""")
out["agent_assignments"] = cur.fetchall()
print(f"\n=== Agent assignments (for escalation tests) ===")
for r in out["agent_assignments"]:
    print(f"  assignment={r[0]} agent={r[1]} landlord={r[2]} prop={r[3]} status={r[4]} scope={r[5]} agent_auth={r[6]}")

# 6. Financial ledger entries (for ledger manipulation tests)
cur.execute("""
  select fle.id, fle.transaction_id, fle.entry_type, fle.account_code,
         fle.debit_kobo, fle.credit_kobo, fle.currency, fle.booking_id
  from financial_ledger_entries fle
  limit 5
""")
out["ledger_entries"] = cur.fetchall()
print(f"\n=== Ledger entries (for manipulation tests) ===")
for r in out["ledger_entries"]:
    print(f"  entry={r[0]} txn={r[1]} type={r[2]} acct={r[3]} debit={r[4]} credit={r[5]} cur={r[6]} booking={r[7]}")

conn.close()

import os
os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase8_prettest_probe.json','w') as f:
    json.dump(out, f, indent=2, default=str)
print(f"\nEvidence: scripts/audit/evidence/phase8_prettest_probe.json")
