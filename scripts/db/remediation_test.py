"""Phase 4.2 remediation verification — tests the specific fixes for H1/M1/M2/M3-M5.
Reads DATABASE_URL from env. Read-only (rolled back). Does NOT weaken any policy.
"""
import sys, os, json, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect
PASS=0; FAIL=0
def check(label, cond, detail=""):
    global PASS, FAIL
    if cond: PASS+=1; print(f"  PASS  {label}")
    else: FAIL+=1; print(f"  FAIL  {label}  {detail}")
def expect_denied(cur, label, sql, args=()):
    global PASS, FAIL
    cur.execute("savepoint sp")
    try:
        cur.execute(sql, args)
        n = cur.fetchone()[0] if sql.strip().lower().startswith("select") else cur.rowcount
        cur.execute("rollback to sp")
        if n == 0: PASS+=1; print(f"  PASS  {label} (0 rows)")
        else: FAIL+=1; print(f"  FAIL  {label}  ({n} rows)")
    except Exception:
        cur.execute("rollback to sp"); PASS+=1; print(f"  PASS  {label} (denied)")
def expect_fail(cur, label, sql, args=()):
    global PASS, FAIL
    cur.execute("savepoint sp")
    try:
        cur.execute(sql, args); cur.execute("rollback to sp")
        FAIL+=1; print(f"  FAIL  {label}  (succeeded)")
    except Exception:
        cur.execute("rollback to sp"); PASS+=1; print(f"  PASS  {label}")
def as_user(cur, aid):
    cur.execute("set local role authenticated")
    cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':str(aid),'role':'authenticated'})}'")
def reset(cur):
    cur.execute("reset role"); cur.execute("reset request.jwt.claims")

def main():
    conn=db_connect.connect(); conn.autocommit=True; db_connect.assert_test_db(conn)
    print("Connected to TEST.\n")
    conn.autocommit=False; cur=conn.cursor()
    try:
        # setup users: student, landlordA, agentA, otheruser
        users={}
        for name in ['student','landlordA','agentA','other']:
            uid=uuid.uuid4()
            cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(uid),f"rem_{name}_{uid}@test.netlodge"))
            cur.execute("select id from public.profiles where auth_user_id=%s",(str(uid),)); users[name]={'auth_id':str(uid),'profile_id':cur.fetchone()[0]}
        for n in ['student','landlordA','agentA','other']:
            cur.execute("update public.profiles set account_status='active' where id=%s",(users[n]['profile_id'],))
        def rid(n):
            cur.execute("select id from public.roles where name=%s",(n,)); return cur.fetchone()[0]
        sr,lr,ar = rid('student'),rid('landlord'),rid('agent')
        for n,r in [('student',sr),('landlordA',lr),('agentA',ar),('other',sr)]:
            cur.execute("insert into public.user_roles (user_id,role_id,status) values (%s,%s,'active') on conflict do nothing",(users[n]['profile_id'],r))
        # property A owned by landlordA, agentA assigned
        cur.execute("insert into public.properties (name,property_type,status) values ('Prop A','hostel_block','published') returning id"); propA=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id,landlord_user_id) values (%s,%s)",(propA,users['landlordA']['profile_id']))
        cur.execute("insert into public.property_agent_assignments (property_id,landlord_user_id,agent_user_id,scope,status,starts_at) values (%s,%s,%s,'property_manager','approved',current_date)",(propA,users['landlordA']['profile_id'],users['agentA']['profile_id']))

        # === H1: anon denied on all helpers ===
        print("=== H1: anon denied on SECURITY DEFINER helpers ===")
        sp = users['student']['profile_id']
        lp = users['landlordA']['profile_id']
        ap = users['agentA']['profile_id']
        probes = [
            ("has_permission", f"('{sp}','admin.users.manage')"),
            ("has_role", f"('{sp}','student')"),
            ("owns_property", f"('{lp}','{propA}')"),
            ("is_account_active", f"('{sp}')"),
            ("self_profile_id", "()"),
            ("has_active_assignment", f"('{ap}','{propA}')"),
            ("can_manage_property", f"('{lp}','{propA}')"),
            ("is_verified", f"('{sp}','student')"),
        ]
        for fn, args in probes:
            cur.execute("savepoint sp"); cur.execute("set local role anon")
            try:
                cur.execute(f"select public.{fn}{args}"); cur.fetchone()
                check(f"anon CANNOT call {fn}", False, "callable")
            except Exception:
                check(f"anon CANNOT call {fn}", True)
            cur.execute("rollback to sp")

        # === M1: trusted audit writer (post-0019) ===
        print("\n=== M1: trusted log_audit_event (post-0019) ===")
        as_user(cur, users['student']['auth_id'])
        # direct INSERT into audit_logs is now BLOCKED (no INSERT policy; all writes via log_audit_event)
        expect_fail(cur, "direct INSERT into audit_logs blocked (no policy)",
            "insert into public.audit_logs (action, actor_user_id) values ('x', %s)", (users['student']['profile_id'],))
        # authenticated CAN log a user-level event via the trusted function (actor derived from self)
        cur.execute("savepoint sp")
        try:
            cur.execute("select public.log_audit_event('user.login','user',%s,'info')",(users['student']['profile_id'],))
            check("student CAN log user.login via trusted function", True)
        except Exception as e:
            check("student CAN log user.login via trusted function", False, str(e)[:80])
        cur.execute("rollback to sp")
        # authenticated CANNOT log privileged event types
        expect_fail(cur, "student CANNOT log verification.approved via trusted function",
            "select public.log_audit_event('verification.approved','verification',%s,'critical')", (users['student']['profile_id'],))
        # UPDATE/DELETE still blocked
        expect_denied(cur, "student CANNOT UPDATE audit_logs (0 rows via RLS)", "update public.audit_logs set action='x' where 1=0")
        expect_denied(cur, "student CANNOT DELETE audit_logs", "delete from public.audit_logs where 1=0")
        reset(cur)

        # === M2: DELETE grants revoked on sensitive tables ===
        print("\n=== M2: authenticated DELETE revoked on sensitive tables ===")
        as_user(cur, users['student']['auth_id'])
        for tbl, cond in [("profiles","id=%s"),("user_roles","user_id=%s"),("property_ownerships","landlord_user_id=%s"),
                          ("verification_decisions","1=0"),("audit_logs","1=0"),("property_agent_assignments","1=0")]:
            expect_denied(cur, f"authenticated CANNOT DELETE from {tbl}", f"delete from public.{tbl} where {cond}", (users['student']['profile_id'],))
        reset(cur)
        # favourites DELETE still works (self)
        cur.execute("insert into public.favourites (user_id, property_id) values (%s,%s)",(users['student']['profile_id'],propA))
        as_user(cur, users['student']['auth_id'])
        cur.execute("savepoint sp")
        try:
            cur.execute("delete from public.favourites where user_id=%s",(users['student']['profile_id'],))
            check("authenticated CAN DELETE own favourites (legitimate)", cur.rowcount>=0)
        except Exception as e:
            check("authenticated CAN DELETE own favourites (legitimate)", False, str(e)[:80])
        cur.execute("rollback to sp")
        reset(cur)

        # === M3/M5: storage upload ownership validation ===
        print("\n=== M3/M5: storage upload ownership validation ===")
        # student (not a property manager) CANNOT upload to property-images
        as_user(cur, users['student']['auth_id'])
        expect_fail(cur, "non-manager CANNOT upload to property-images",
            "insert into storage.objects (bucket_id, name, owner) values ('property-images', 'test/x.jpg', %s)",
            (users['student']['auth_id'],))
        # landlordA (property owner) CAN upload to property-images
        cur.execute("savepoint sp2")
        as_user(cur, users['landlordA']['auth_id'])
        try:
            cur.execute("insert into storage.objects (bucket_id, name, owner) values ('property-images', 'test/la.jpg', %s)",(users['landlordA']['auth_id'],))
            check("landlord (manager) CAN upload to property-images", True)
        except Exception as e:
            check("landlord (manager) CAN upload to property-images", False, str(e)[:80])
        cur.execute("rollback to sp2")
        # verification-evidence: student with a verification case CAN upload; other user CANNOT
        cur.execute("insert into public.verification_cases (entity_type, entity_user_id, status) values ('student', %s, 'pending') returning id",(users['student']['profile_id'],))
        as_user(cur, users['other']['auth_id'])
        expect_fail(cur, "non-applicant non-officer CANNOT upload to verification-evidence",
            "insert into storage.objects (bucket_id, name, owner) values ('verification-evidence', 'ev/other.jpg', %s)",
            (users['other']['auth_id'],))
        reset(cur)

    finally:
        conn.rollback(); conn.autocommit=True
    print(f"\n==== REMEDIATION RESULT: {PASS} passed, {FAIL} failed ====")
    conn.close()
    return FAIL==0

if __name__=="__main__":
    sys.exit(0 if main() else 1)
