"""Phase 4.1 audit probes — additional verification cases run independently.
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

def main():
    conn=db_connect.connect(); conn.autocommit=True; db_connect.assert_test_db(conn)
    print("Connected to TEST. Running audit probes.\n")
    conn.autocommit=False
    cur=conn.cursor()
    try:
        # make a real user to probe
        uid=uuid.uuid4()
        cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(uid),f"probe_{uid}@test.netlodge"))
        cur.execute("select id from public.profiles where auth_user_id=%s",(str(uid),)); pid=cur.fetchone()[0]
        cur.execute("update public.profiles set account_status='active' where id=%s",(pid,))
        # grant super_admin to probe user (as postgres, bypasses RLS)
        cur.execute("select id from public.roles where name='super_admin'"); srid=cur.fetchone()[0]
        cur.execute("insert into public.user_roles (user_id,role_id,status) values (%s,%s,'active') on conflict do nothing",(pid,srid))

        # === anon probe (HIGH severity if callable) ===
        print("=== anon probing SECURITY DEFINER helpers ===")
        cur.execute("savepoint sp")
        cur.execute("set local role anon")
        anon_can = {}
        for fn, args in [("has_permission", f"('{pid}','admin.users.manage')"),
                         ("has_role", f"('{pid}','super_admin')"),
                         ("owns_property", f"('{pid}','00000000-0000-0000-0000-000000000000')"),
                         ("is_account_active", f"('{pid}')")]:
            cur.execute("rollback to sp")
            cur.execute("set local role anon")
            try:
                cur.execute(f"select public.{fn}{args}")
                anon_can[fn] = cur.fetchone()[0]
            except Exception as e:
                anon_can[fn] = f"DENIED:{type(e).__name__}"
        check("anon CANNOT call has_permission", str(anon_can["has_permission"]).startswith("DENIED"), f"anon got {anon_can['has_permission']} (PROBE LEAK)")
        check("anon CANNOT call has_role", str(anon_can["has_role"]).startswith("DENIED"), f"anon got {anon_can['has_role']}")
        check("anon CANNOT call owns_property", str(anon_can["owns_property"]).startswith("DENIED"), f"anon got {anon_can['owns_property']}")
        check("anon CANNOT call is_account_active", str(anon_can["is_account_active"]).startswith("DENIED"), f"anon got {anon_can['is_account_active']}")
        cur.execute("rollback to sp")

        # === audit_logs forgery (actor_user_id spoofing) ===
        print("\n=== audit_logs forgery (spoofed actor_user_id) ===")
        cur.execute("set local role authenticated")
        cur.execute("set local request.jwt.claims to '%s'"%json.dumps({"sub":str(uid),"role":"authenticated"}))
        cur.execute("savepoint sp2")
        forged=False
        try:
            cur.execute("insert into public.audit_logs (action, actor_user_id, severity) values ('FORGED_PRIVILEGED', '33333333-3333-3333-3333-333333333333', 'critical')")
            forged=True
        except Exception:
            forged=False
        cur.execute("rollback to sp2")
        check("authenticated CANNOT forge audit log with fake actor_user_id", not forged, "INSERT with spoofed actor SUCCEEDED (audit forgery)")

        # === student cannot change own account_status ===
        print("\n=== account_status self-change ===")
        # reset to postgres for fixture creation
        cur.execute("set local role postgres")
        cur.execute("reset request.jwt.claims")
        # make a student
        suid=uuid.uuid4()
        cur.execute("insert into auth.users (id,aud,role,email,email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",(str(suid),f"stu_{suid}@test.netlodge"))
        cur.execute("select id from public.profiles where auth_user_id=%s",(str(suid),)); spid=cur.fetchone()[0]
        cur.execute("update public.profiles set account_status='active' where id=%s",(spid,))
        cur.execute("set local role authenticated")
        cur.execute("set local request.jwt.claims to '%s'"%json.dumps({"sub":str(suid),"role":"authenticated"}))
        cur.execute("savepoint sp3")
        try:
            cur.execute("update public.profiles set account_status='banned' where id=%s",(spid,))
            n=cur.rowcount
            check("student CANNOT change own account_status", n==0, f"{n} rows updated (SELF-BAN possible)")
        except Exception:
            check("student CANNOT change own account_status", True)
        cur.execute("rollback to sp3")

        # === applicant cannot approve own verification ===
        print("\n=== verification self-approval ===")
        cur.execute("insert into public.verification_cases (entity_type, entity_user_id, status) values ('student', %s, 'pending') returning id",(spid,))
        vc=cur.fetchone()[0]
        cur.execute("set local role authenticated")
        cur.execute("set local request.jwt.claims to '%s'"%json.dumps({"sub":str(suid),"role":"authenticated"}))
        cur.execute("savepoint sp4")
        try:
            cur.execute("insert into public.verification_decisions (verification_case_id, decision, decided_by, reason) values (%s,'approved',%s,'self')",(vc,spid))
            check("applicant CANNOT approve own verification", False, "self-approval SUCCEEDED")
        except Exception:
            check("applicant CANNOT approve own verification", True)
        cur.execute("rollback to sp4")
        cur.execute("rollback to sp")

    finally:
        conn.rollback(); conn.autocommit=True
    print(f"\n==== AUDIT PROBE RESULT: {PASS} passed, {FAIL} failed ====")
    conn.close()
    return FAIL==0

if __name__=="__main__":
    sys.exit(0 if main() else 1)
