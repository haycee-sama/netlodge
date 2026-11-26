#!/usr/bin/env python3
"""Probe existing test identities + auth model for Phase 6 test suite design.
Read-only. Determines:
  - which profiles exist with which roles
  - whether verification_officer / admin test accounts exist
  - how to impersonate a user in RLS tests (auth.uid() override mechanism)
  - existing verification_cases state
"""
import sys, json
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

conn = db_connect.connect(); cur = conn.cursor()
out = {}

# 1. How many profiles, and which roles are assigned
cur.execute("""select count(*) from public.profiles""")
out['profile_count'] = cur.fetchone()[0]

cur.execute("""
  select r.name as role, count(ur.id) as assignments,
         count(*) filter (where ur.status='active') as active
  from public.roles r
  left join public.user_roles ur on ur.role_id=r.id
  group by r.name
  order by r.name
""")
out['role_assignments'] = cur.fetchall()

# 2. Sample of users with admin roles (for officer/admin test identity)
cur.execute("""
  select p.id, p.email, r.name as role, ur.status
  from public.profiles p
  join public.user_roles ur on ur.user_id=p.id
  join public.roles r on r.id=ur.role_id
  where r.name in ('verification_officer','operations_admin','super_admin','root_admin','risk_admin')
    and ur.status='active'
  order by r.name, p.email
  limit 15
""")
out['admin_users'] = cur.fetchall()

# 3. Students/landlords for verification tests
cur.execute("""
  select p.id, p.email, sp.verification_status
  from public.profiles p
  join public.student_profiles sp on sp.user_id=p.id
  limit 5
""")
out['students'] = cur.fetchall()

cur.execute("""
  select p.id, p.email, lp.verification_status
  from public.profiles p
  join public.landlord_profiles lp on lp.user_id=p.id
  limit 5
""")
out['landlords'] = cur.fetchall()

# 4. Existing verification cases
cur.execute("""
  select vc.id, vc.entity_type, vc.entity_user_id, vc.entity_property_id, vc.status, vc.reviewed_by
  from public.verification_cases vc
  order by vc.created_at desc
  limit 10
""")
out['verification_cases'] = cur.fetchall()

# 5. How does auth.uid() get set in tests? Check if there's a test helper
# that sets a custom claim / local variable. Supabase RLS reads auth.uid()
# which is set by the JWT. In direct psql we can use set_config('request.jwt.claims',...)
# or set role + set row_security.
cur.execute("""select setting from pg_settings where name='row_security'""")
out['row_security_setting'] = cur.fetchone()

# 6. Check if there's an existing test impersonation pattern in scripts/
import os
test_scripts = []
for root, dirs, files in os.walk('/home/z/my-project/netlodge/scripts'):
    for f in files:
        if f.endswith('.py') and ('test' in f.lower() or 'impersonate' in f.lower() or 'rls' in f.lower()):
            test_scripts.append(os.path.join(root, f))
out['test_scripts'] = test_scripts[:10]

conn.close()

print(json.dumps(out, indent=2, default=str))
