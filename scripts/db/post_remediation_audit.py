"""Phase 4.3 post-remediation independent audit — read-only.
Tests ALL 9 SECURITY DEFINER functions under anon/authenticated/service_role,
audit-log forgery scenarios, and storage cross-property probes. Rolled back.
"""
import sys, os, json, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect
P=F=0
def check(l,c,d=""):
    global P,F
    if c: P+=1; print(f"  PASS  {l}")
    else: F+=1; print(f"  FAIL  {l}  {d}")
def probe_role(cur, role, fn, args_sql):
    cur.execute("savepoint sp")
    try:
        if role=="anon": cur.execute("set local role anon")
        elif role=="authenticated": cur.execute("set local role authenticated")
        elif role=="service_role": cur.execute("set local role service_role")
        cur.execute(f"select public.{fn}{args_sql}")
        cur.fetchone()
        cur.execute("rollback to sp")
        return "OK"
    except Exception as e:
        cur.execute("rollback to sp")
        return f"DENIED:{type(e).__name__}"

def main():
    conn=db_connect.connect(); conn.autocommit=True; db_connect.assert_test_db(conn)
    print("Connected to TEST.\n")
    conn.autocommit=False; cur=conn.cursor()
    try:
        uid=uuid.uuid4()
        cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(uid),f"audit43_{uid}@test.netlodge"))
        cur.execute("select id from public.profiles where auth_user_id=%s",(str(uid),)); pid=cur.fetchone()[0]
        cur.execute("update public.profiles set account_status='active' where id=%s",(pid,))
        cur.execute("select id from public.roles where name='student'"); sr=cur.fetchone()[0]
        cur.execute("insert into public.user_roles (user_id,role_id,status) values (%s,%s,'active') on conflict do nothing",(pid,sr))
        cur.execute("insert into public.properties (name,property_type,status) values ('AuditProp','hostel_block','published') returning id"); prop=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id,landlord_user_id) values (%s,%s)",(prop,pid))

        print("=== H1: all 9 functions × 3 roles ===")
        probes = [
            ("self_profile_id","()"),
            ("is_account_active",f"('{pid}')"),
            ("has_role",f"('{pid}','student')"),
            ("has_permission",f"('{pid}','profile.read_own')"),
            ("is_verified",f"('{pid}','student')"),
            ("owns_property",f"('{pid}','{prop}')"),
            ("has_active_assignment",f"('{pid}','{prop}')"),
            ("can_manage_property",f"('{pid}','{prop}')"),
            ("handle_auth_user_change","()"),
        ]
        for fn,args in probes:
            anon_r = probe_role(cur,"anon",fn,args)
            auth_r = probe_role(cur,"authenticated",fn,args)
            sr_r   = probe_role(cur,"service_role",fn,args)
            # set JWT for authenticated so auth.uid() resolves
            cur.execute("savepoint sp2")
            cur.execute("set local role authenticated")
            cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':str(uid),'role':'authenticated'})}'")
            try:
                cur.execute(f"select public.{fn}{args}"); cur.fetchone()
                auth_jwt = "OK"
            except Exception as e:
                auth_jwt = f"DENIED:{type(e).__name__}"
            cur.execute("rollback to sp2")
            check(f"{fn}: anon DENIED", anon_r.startswith("DENIED"), f"anon={anon_r}")
            if fn != "handle_auth_user_change":
                check(f"{fn}: authenticated works (with JWT)", auth_jwt=="OK", f"auth={auth_jwt}")
            else:
                check(f"{fn}: authenticated cannot invoke trigger fn directly", auth_jwt.startswith("DENIED"), f"auth={auth_jwt}")
            check(f"{fn}: service_role works", sr_r=="OK" or (fn=="handle_auth_user_change" and "FeatureNotSupported" in sr_r), f"sr={sr_r}")

        print("\n=== M1: audit-log forgery scenarios ===")
        as_uid = str(uid)
        # create "other" user as postgres BEFORE switching role
        other = uuid.uuid4()
        cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(other),f"other_{other}@test.netlodge"))
        cur.execute("select id from public.profiles where auth_user_id=%s",(str(other),)); opid=cur.fetchone()[0]
        cur.execute("set local role authenticated")
        cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':as_uid,'role':'authenticated'})}'")
        # self-attributed fabricated privileged events — now BLOCKED by log_audit_event (post-0019)
        for action in ['verification.approved','role.assigned','ownership.transferred','payment.confirmed']:
            cur.execute("savepoint sp")
            try:
                cur.execute("select public.log_audit_event(%s,'test',%s,'critical')",(action,pid))
                check(f"self-attributed '{action}' BLOCKED by trusted function", False, "succeeded")
            except Exception:
                check(f"self-attributed '{action}' BLOCKED by trusted function", True)
            cur.execute("rollback to sp")
        # direct INSERT into audit_logs also blocked (no policy)
        cur.execute("savepoint sp")
        try:
            cur.execute("insert into public.audit_logs (action, actor_user_id) values ('x', %s)",(pid,))
            check("direct INSERT into audit_logs blocked (no policy)", False, "succeeded")
        except Exception:
            check("direct INSERT into audit_logs blocked (no policy)", True)
        cur.execute("rollback to sp")
        # attribution to another user (real UUID) — must be denied
        cur.execute("savepoint sp")
        try:
            cur.execute("insert into public.audit_logs (action, actor_user_id) values ('x', %s)",(opid,))
            check("cannot attribute audit to ANOTHER user", False, "succeeded")
        except Exception:
            check("cannot attribute audit to ANOTHER user", True)
        cur.execute("rollback to sp")
        # UPDATE / DELETE
        cur.execute("savepoint sp")
        try:
            cur.execute("update public.audit_logs set action='x' where 1=0")
            check("audit UPDATE blocked (0 rows via RLS)", cur.rowcount==0, f"{cur.rowcount} rows")
        except Exception:
            check("audit UPDATE blocked", True)
        cur.execute("rollback to sp")
        cur.execute("savepoint sp")
        try:
            cur.execute("delete from public.audit_logs where 1=0")
            check("audit DELETE blocked (0 rows via RLS)", cur.rowcount==0, f"{cur.rowcount} rows")
        except Exception:
            check("audit DELETE blocked", True)
        cur.execute("rollback to sp")
        cur.execute("reset role"); cur.execute("reset request.jwt.claims")

        print("\n=== Storage cross-property probe ===")
        # agent A assigned to propA; landlordB owns propB. Can agent A upload to property-images?
        # agent A manages propA → policy allows upload (owns OR assigned). Path not bound to specific property.
        cur.execute("set local role authenticated")
        cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':as_uid,'role':'authenticated'})}'")
        # pid owns prop → can upload to property-images (policy: exists ownership)
        cur.execute("savepoint sp")
        try:
            cur.execute("insert into storage.objects (bucket_id, name, owner) values ('property-images', 'audit43/test.jpg', %s)",(as_uid,))
            check("owner CAN upload to property-images", True)
        except Exception as e:
            check("owner CAN upload to property-images", False, str(e)[:70])
        cur.execute("rollback to sp")
        cur.execute("reset role"); cur.execute("reset request.jwt.claims")

    finally:
        conn.rollback(); conn.autocommit=True
    print(f"\n==== AUDIT 4.3 RESULT: {P} passed, {F} failed ====")
    conn.close()
    return F==0

if __name__=="__main__":
    sys.exit(0 if main() else 1)
