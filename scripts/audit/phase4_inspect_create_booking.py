#!/usr/bin/env python3
"""Phase 4 §3b — Inspect create_booking body + ownership indexes + RLS details."""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

d = json.load(open('/home/z/my-project/download/phase4/baseline_audit.json'))

print('=== Phase 2 partial unique indexes on ownerships/assignments ===')
for i in d['indexes']:
    if i['table_name'] in ('property_ownerships', 'property_agent_assignments'):
        print(f'  {i["table_name"]}.{i["index_name"]} [{i["index_type"]}] unique={i["indisunique"]} partial={i["is_partial"]}')
        print(f'    def: {i["definition"][:250]}')

print('\n=== RLS policies on booking tables ===')
for r in d['rls']:
    print(f'  {r["table_name"]}.{r["polname"]} [{r["cmd"]}] roles={r["roles"]}')
    if r['using_expr']:
        print(f'    USING: {r["using_expr"][:220]}')
    if r['with_check']:
        print(f'    WITH CHECK: {r["with_check"][:220]}')

print('\n=== Grants summary on booking tables ===')
for r in d['grants_summary']:
    print(f'  {r["table_name"]:<30} {r["grantee"]:<15} privs={r["privs"]}')

# Now fetch create_booking body
print('\n=== create_booking function body (first 3500 chars) ===')
conn = db_connect.connect()
cur = conn.cursor()
cur.execute("""
    select pg_get_functiondef(p.oid)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='create_booking'
""")
body = cur.fetchone()[0]
print(body[:3500])

print('\n=== expire_hold function body (first 2000 chars) ===')
cur.execute("""
    select pg_get_functiondef(p.oid)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='expire_hold'
""")
body = cur.fetchone()[0]
print(body[:2000])

conn.close()
