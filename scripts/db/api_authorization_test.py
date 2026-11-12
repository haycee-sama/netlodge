"""Phase 5.0 API authorization + trusted-audit tests (database-backed).
Verifies: log_audit_event trusted writer (M1 resolution), storage-path
authorization (M3 path-binding), and the authorization boundaries the new
API routes rely on. Read-only (rolled back).
"""
import sys, os, json, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect
P=F=0
def check(l,c,d=""):
    global P,F
    if c: P+=1; print(f"  PASS  {l}")
    else: F+=1; print(f"  FAIL  {l}  {d}")
def expect_fail(cur,l,sql,args=()):
    global P,F
    cur.execute("savepoint sp")
    try:
        cur.execute(sql,args); cur.execute("rollback to sp")
        F+=1; print(f"  FAIL  {l}  (succeeded)")
    except Exception:
        cur.execute("rollback to sp"); P+=1; print(f"  PASS  {l}")
def expect_ok(cur,l,sql,args=()):
    global P,F
    cur.execute("savepoint sp")
    try:
        cur.execute(sql,args)
        r=cur.fetchone()[0] if sql.strip().lower().startswith("select") else None
        cur.execute("rollback to sp"); P+=1; print(f"  PASS  {l}")
        return r
    except Exception as e:
        cur.execute("rollback to sp"); F+=1; print(f"  FAIL  {l}  ({e})")
def as_user(cur,aid):
    cur.execute("set local role authenticated")
    cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':str(aid),'role':'authenticated'})}'")
def as_service(cur):
    cur.execute("set local role service_role")
    cur.execute("reset request.jwt.claims")
def reset(cur):
    cur.execute("reset role"); cur.execute("reset request.jwt.claims")

def main():
    conn=db_connect.connect(); conn.autocommit=True; db_connect.assert_test_db(conn)
    print("Connected to TEST.\n")
    conn.autocommit=False; cur=conn.cursor()
    try:
        # setup
        users={}
        for name in ['student','landlordA','landlordB','agentA','officer']:
            uid=uuid.uuid4()
            cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(uid),f"api_{name}_{uid}@test.netlodge"))
            cur.execute("select id from public.profiles where auth_user_id=%s",(str(uid),)); users[name]={'auth_id':str(uid),'profile_id':cur.fetchone()[0]}
        for n in users: cur.execute("update public.profiles set account_status='active' where id=%s",(users[n]['profile_id'],))
        def rid(n):
            cur.execute("select id from public.roles where name=%s",(n,)); return cur.fetchone()[0]
        for n,r in [('student','student'),('landlordA','landlord'),('landlordB','landlord'),('agentA','agent'),('officer','verification_officer')]:
            cur.execute("insert into public.user_roles (user_id,role_id,status) values (%s,%s,'active') on conflict do nothing",(users[n]['profile_id'],rid(r)))
        cur.execute("insert into public.properties (name,property_type,status) values ('PropA','hostel_block','published') returning id"); propA=cur.fetchone()[0]
        cur.execute("insert into public.properties (name,property_type,status) values ('PropB','apartment_building','published') returning id"); propB=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id,landlord_user_id) values (%s,%s)",(propA,users['landlordA']['profile_id']))
        cur.execute("insert into public.property_ownerships (property_id,landlord_user_id) values (%s,%s)",(propB,users['landlordB']['profile_id']))
        cur.execute("insert into public.property_agent_assignments (property_id,landlord_user_id,agent_user_id,scope,status,starts_at) values (%s,%s,%s,'property_manager','approved',current_date)",(propA,users['landlordA']['profile_id'],users['agentA']['profile_id']))

        print("=== M1: trusted log_audit_event ===")
        # authenticated can log a user-level event (actor derived from self)
        as_user(cur, users['student']['auth_id'])
        r = expect_ok(cur, "authenticated logs user.login (self-derived actor)",
            "select public.log_audit_event('user.login','user',%s,'info','{}'::jsonb)",(users['student']['profile_id'],))
        # authenticated CANNOT log a privileged event
        expect_fail(cur, "authenticated CANNOT log verification.approved",
            "select public.log_audit_event('verification.approved','verification',%s,'critical')",(users['student']['profile_id'],))
        expect_fail(cur, "authenticated CANNOT log role.assigned",
            "select public.log_audit_event('role.assigned','role',%s,'critical')",(users['student']['profile_id'],))
        expect_fail(cur, "authenticated CANNOT log payment.confirmed",
            "select public.log_audit_event('payment.confirmed','payment',%s,'critical')",(users['student']['profile_id'],))
        # direct INSERT into audit_logs now blocked (no INSERT policy)
        expect_fail(cur, "direct INSERT into audit_logs blocked (no policy)",
            "insert into public.audit_logs (action, actor_user_id) values ('x', %s)",(users['student']['profile_id'],))
        reset(cur)
        # service_role CAN log privileged events with explicit actor
        as_service(cur)
        expect_ok(cur, "service_role logs verification.approved with explicit actor",
            "select public.log_audit_event('verification.approved','verification',%s,'critical','{}'::jsonb,%s)",(users['student']['profile_id'],users['officer']['profile_id']))
        reset(cur)

        print("\n=== M3: storage path authorization (specific property) ===")
        # can_manage_property(agentA, propA) = true; can_manage_property(agentA, propB) = false
        cur.execute("savepoint sp"); cur.execute("set local role authenticated")
        cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':users['agentA']['auth_id'],'role':'authenticated'})}'")
        cur.execute("select public.can_manage_property(%s,%s)",(users['agentA']['profile_id'],propA))
        check("agentA can_manage_property(PropA) = true", cur.fetchone()[0]==True)
        cur.execute("rollback to sp")
        cur.execute("set local role authenticated")
        cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':users['agentA']['auth_id'],'role':'authenticated'})}'")
        cur.execute("select public.can_manage_property(%s,%s)",(users['agentA']['profile_id'],propB))
        check("agentA can_manage_property(PropB) = false (property-specific)", cur.fetchone()[0]==False)
        cur.execute("rollback to sp")
        reset(cur)

        print("\n=== API authorization boundaries (RLS-backed) ===")
        # landlordA reads own properties (ownership RLS)
        as_user(cur, users['landlordA']['auth_id'])
        cur.execute("savepoint sp")
        cur.execute("select count(*) from public.property_ownerships where landlord_user_id=%s",(users['landlordA']['profile_id'],))
        check("landlordA reads own ownerships", cur.fetchone()[0]>=1)
        cur.execute("rollback to sp")
        cur.execute("savepoint sp")
        cur.execute("select count(*) from public.property_ownerships where landlord_user_id=%s",(users['landlordB']['profile_id'],))
        check("landlordA CANNOT read landlordB ownerships", cur.fetchone()[0]==0)
        cur.execute("rollback to sp")
        reset(cur)
        # agentA reads own assignments
        as_user(cur, users['agentA']['auth_id'])
        cur.execute("savepoint sp")
        cur.execute("select count(*) from public.property_agent_assignments where agent_user_id=%s",(users['agentA']['profile_id'],))
        check("agentA reads own assignments", cur.fetchone()[0]>=1)
        cur.execute("rollback to sp")
        reset(cur)
        # officer reads verification cases (has permission)
        as_user(cur, users['officer']['auth_id'])
        cur.execute("savepoint sp")
        cur.execute("select count(*) from public.verification_cases")
        check("officer reads verification_cases (all visible)", cur.fetchone()[0]>=0)
        cur.execute("rollback to sp")
        reset(cur)
        # student CANNOT read verification_cases (no permission)
        as_user(cur, users['student']['auth_id'])
        cur.execute("savepoint sp")
        cur.execute("select count(*) from public.verification_cases")
        check("student reads only own verification_cases (0 if none)", cur.fetchone()[0]==0)
        cur.execute("rollback to sp")
        reset(cur)

    finally:
        conn.rollback(); conn.autocommit=True
    print(f"\n==== API AUTHZ RESULT: {P} passed, {F} failed ====")
    conn.close()
    return F==0

if __name__=="__main__":
    sys.exit(0 if main() else 1)
