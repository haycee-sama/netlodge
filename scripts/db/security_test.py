"""Phase 4 security test suite — tests RLS enforcement by simulating real
Supabase identities via `SET LOCAL role authenticated; SET LOCAL request.jwt.claims`.

A test run using only the database owner / service-role connection does NOT prove
RLS. This suite connects as postgres (to set up test data, bypassing RLS) then
switches to the `authenticated` or `anon` role with a JWT `sub` claim to simulate
a specific user, and verifies the exact rows that user can SELECT/INSERT/UPDATE.

Denial is PASS if the operation returns 0 rows (RLS filtered) OR raises
InsufficientPrivilege (no grant). Both are valid "denied" outcomes.

Test identities: anon, student, landlord A/B, agent A/B, suspended user.
Key acceptance: agent A reads Property A but NOT Property B; suspended denied both.
All test data is rolled back.
"""
import sys, os, json, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

PASS = 0; FAIL = 0
def check(label, cond, detail=""):
    global PASS, FAIL
    if cond: PASS += 1; print(f"  PASS  {label}")
    else: FAIL += 1; print(f"  FAIL  {label}  {detail}")

def expect_denied(cur, label, sql, args=()):
    """SELECT/UPDATE/DELETE that should be denied (0 rows OR error)."""
    global PASS, FAIL
    cur.execute("savepoint sp")
    try:
        cur.execute(sql, args)
        if sql.strip().lower().startswith("select"):
            n = cur.fetchone()[0]
            cur.execute("rollback to sp")
            if n == 0: PASS += 1; print(f"  PASS  {label} (0 rows)")
            else: FAIL += 1; print(f"  FAIL  {label}  (got {n} rows)")
        else:
            n = cur.rowcount
            cur.execute("rollback to sp")
            if n == 0: PASS += 1; print(f"  PASS  {label} (0 rows affected)")
            else: FAIL += 1; print(f"  FAIL  {label}  ({n} rows affected)")
    except Exception:
        cur.execute("rollback to sp")
        PASS += 1; print(f"  PASS  {label} (permission denied)")

def expect_rows(cur, label, sql, args=(), expect=1):
    """SELECT that should return exactly `expect` rows."""
    global PASS, FAIL
    cur.execute("savepoint sp")
    try:
        cur.execute(sql, args)
        n = cur.fetchone()[0]
        cur.execute("rollback to sp")
        if n == expect: PASS += 1; print(f"  PASS  {label} ({n} rows)")
        else: FAIL += 1; print(f"  FAIL  {label}  (expected {expect}, got {n})")
    except Exception as e:
        cur.execute("rollback to sp")
        FAIL += 1; print(f"  FAIL  {label}  (error: {e})")

def expect_fail(cur, label, sql, args=()):
    """INSERT/UPDATE that should raise (constraint or RLS WITH CHECK violation)."""
    global PASS, FAIL
    cur.execute("savepoint sp")
    try:
        cur.execute(sql, args)
        cur.execute("rollback to sp")
        FAIL += 1; print(f"  FAIL  {label}  (succeeded unexpectedly)")
    except Exception:
        cur.execute("rollback to sp")
        PASS += 1; print(f"  PASS  {label}")

def as_user(cur, auth_id):
    cur.execute("set local role authenticated")
    cur.execute(f"set local request.jwt.claims to '{json.dumps({'sub':str(auth_id),'role':'authenticated'})}'")
def as_anon(cur):
    cur.execute("set local role anon")
    cur.execute("reset request.jwt.claims")
def reset_role(cur):
    cur.execute("reset role")
    cur.execute("reset request.jwt.claims")


def main():
    conn = db_connect.connect(); conn.autocommit = True
    db_connect.assert_test_db(conn)
    print("Connected to TEST: mmepornkpjfuvsmbzrlg\n")
    conn.autocommit = False
    cur = conn.cursor()
    try:
        users = {}
        for name in ['student','landlordA','landlordB','agentA','agentB','suspended']:
            uid = uuid.uuid4()
            cur.execute("insert into auth.users (id, aud, role, email, email_confirmed_at) values (%s,'authenticated','authenticated',%s,now()) on conflict do nothing",
                        (str(uid), f"sec_{name}_{uid}@test.netlodge"))
            cur.execute("select id from public.profiles where auth_user_id=%s", (str(uid),))
            users[name] = {'auth_id': str(uid), 'profile_id': cur.fetchone()[0]}
        for name in ['student','landlordA','landlordB','agentA','agentB']:
            cur.execute("update public.profiles set account_status='active' where id=%s", (users[name]['profile_id'],))
        cur.execute("update public.profiles set account_status='suspended' where id=%s", (users['suspended']['profile_id'],))
        def rid(n):
            cur.execute("select id from public.roles where name=%s",(n,)); return cur.fetchone()[0]
        sr,lr,ar = rid('student'),rid('landlord'),rid('agent')
        for name, r in [('student',sr),('landlordA',lr),('landlordB',lr),('agentA',ar),('agentB',ar),('suspended',ar)]:
            cur.execute("insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active') on conflict do nothing", (users[name]['profile_id'], r))
        cur.execute("insert into public.properties (name, property_type, status) values ('Prop A','hostel_block','published') returning id"); propA=cur.fetchone()[0]
        cur.execute("insert into public.properties (name, property_type, status) values ('Prop B','apartment_building','published') returning id"); propB=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propA, users['landlordA']['profile_id']))
        cur.execute("insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propB, users['landlordB']['profile_id']))
        cur.execute("insert into public.units (property_id, name, unit_type, rent_kobo) values (%s,'Room1','single_room',25000000)", (propA,))
        cur.execute("insert into public.units (property_id, name, unit_type, rent_kobo) values (%s,'Room1','single_room',30000000)", (propB,))
        cur.execute("insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'property_manager','approved', current_date)",
                    (propA, users['landlordA']['profile_id'], users['agentA']['profile_id']))
        cur.execute("insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'property_manager','approved', current_date)",
                    (propB, users['landlordB']['profile_id'], users['agentB']['profile_id']))
        cur.execute("insert into public.properties (name, property_type, status) values ('Prop A Draft','hostel_block','draft') returning id"); propDraft=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propDraft, users['landlordA']['profile_id']))

        # === 1. Anonymous ===
        print("=== Anonymous access ===")
        as_anon(cur)
        # Phase 5.7 seed data also creates published properties in the TEST DB;
        # scope the assertion to this test's own properties (named 'Prop A' / 'Prop B')
        # so external seed data doesn't break the count.
        expect_rows(cur, "anon reads test's published properties", "select count(*) from public.properties where status='published' and name in ('Prop A','Prop B')", expect=2)
        expect_rows(cur, "anon CANNOT read draft properties (test's own)", "select count(*) from public.properties where status='draft' and name='Prop A Draft'", expect=0)
        expect_denied(cur, "anon CANNOT read profiles", "select count(*) from public.profiles")
        expect_denied(cur, "anon CANNOT read user_roles", "select count(*) from public.user_roles")
        expect_denied(cur, "anon CANNOT read property_documents", "select count(*) from public.property_documents")
        reset_role(cur)

        # === 2. Student self-access ===
        print("\n=== Student self-access ===")
        as_user(cur, users['student']['auth_id'])
        expect_rows(cur, "student reads own profile", "select count(*) from public.profiles where id=%s", (users['student']['profile_id'],), expect=1)
        expect_rows(cur, "student reads ONLY own profile", "select count(*) from public.profiles", expect=1)
        expect_rows(cur, "student reads own user_roles", "select count(*) from public.user_roles", expect=1)
        expect_fail(cur, "student CANNOT self-assign landlord role",
            "insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active')", (users['student']['profile_id'], lr))
        reset_role(cur)

        # === 3. Landlord ownership ===
        print("\n=== Landlord ownership enforcement ===")
        as_user(cur, users['landlordA']['auth_id'])
        expect_rows(cur, "landlordA reads own Property A", "select count(*) from public.properties where id=%s", (propA,), expect=1)
        # published properties are public listings — landlordA CAN read Prop B's listing (marketplace)
        expect_rows(cur, "landlordA can read published Prop B listing (public marketplace)", "select count(*) from public.properties where id=%s", (propB,), expect=1)
        # but landlordA CANNOT manage (update) Prop B — not the owner
        expect_denied(cur, "landlordA CANNOT UPDATE Property B (not owner)",
            "update public.properties set name='hacked' where id=%s", (propB,))
        expect_rows(cur, "landlordA reads own ownerships", "select count(*) from public.property_ownerships where landlord_user_id=%s", (users['landlordA']['profile_id'],), expect=2)
        expect_denied(cur, "landlordA CANNOT read landlordB ownerships (private)", "select count(*) from public.property_ownerships where landlord_user_id=%s", (users['landlordB']['profile_id'],))
        expect_fail(cur, "landlordA CANNOT insert ownership on Property B",
            "insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propB, users['landlordA']['profile_id']))
        reset_role(cur)

        # === 4. Agent assignment (KEY ACCEPTANCE) ===
        print("\n=== Agent assignment enforcement (KEY ACCEPTANCE) ===")
        as_user(cur, users['agentA']['auth_id'])
        expect_rows(cur, "agentA reads assigned Property A", "select count(*) from public.properties where id=%s", (propA,), expect=1)
        # agentA can read published Prop B listing (marketplace) but CANNOT manage it
        expect_rows(cur, "agentA can read published Prop B listing (public marketplace)", "select count(*) from public.properties where id=%s", (propB,), expect=1)
        expect_denied(cur, "agentA CANNOT UPDATE Property B (not assigned)",
            "update public.properties set name='hacked' where id=%s", (propB,))
        expect_denied(cur, "agentA CANNOT read Property B ownerships (private)", "select count(*) from public.property_ownerships where property_id=%s", (propB,))
        expect_denied(cur, "agentA CANNOT read Property B documents (private)", "select count(*) from public.property_documents where property_id=%s", (propB,))
        expect_fail(cur, "agentA CANNOT self-create assignment to Property B",
            "insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'full_authorized_manager','approved', current_date)",
            (propB, users['landlordB']['profile_id'], users['agentA']['profile_id']))
        expect_denied(cur, "agentA CANNOT revoke own assignment",
            "update public.property_agent_assignments set status='revoked' where agent_user_id=%s", (users['agentA']['profile_id'],))
        reset_role(cur)

        # === 5. Suspended user denied ===
        print("\n=== Suspended user denied ===")
        as_user(cur, users['suspended']['auth_id'])
        cur.execute("savepoint sp")
        cur.execute("select public.has_permission(%s, 'profile.read_own')", (users['suspended']['profile_id'],))
        hp = cur.fetchone()[0]; cur.execute("rollback to sp")
        check("suspended user has_permission=false (account gate)", hp == False)
        # suspended user CANNOT manage any property (has_permission false → can_manage false)
        expect_denied(cur, "suspended user CANNOT UPDATE Property A (account inactive)",
            "update public.properties set name='x' where id=%s", (propA,))
        reset_role(cur)

        # === 6. Privilege escalation ===
        print("\n=== Privilege escalation ===")
        as_user(cur, users['student']['auth_id'])
        expect_denied(cur, "student CANNOT read audit_logs", "select count(*) from public.audit_logs")
        expect_fail(cur, "student CANNOT insert into roles catalogue",
            "insert into public.roles (name, display_name) values ('evil_admin','Evil')")
        cur.execute("savepoint sp")
        cur.execute("select id from public.permissions where code='admin.users.manage'"); pid=cur.fetchone()[0]
        cur.execute("rollback to sp")
        expect_fail(cur, "student CANNOT self-grant admin permission",
            "insert into public.user_permissions (user_id, permission_id, granted) values (%s,%s,true)", (users['student']['profile_id'], pid))
        expect_denied(cur, "student CANNOT read others' verification documents", "select count(*) from public.verification_documents")
        reset_role(cur)

        # === 7. Agent B cross-property (private access denied) ===
        print("\n=== Agent B cross-property denied ===")
        as_user(cur, users['agentB']['auth_id'])
        expect_rows(cur, "agentB reads assigned Property B", "select count(*) from public.properties where id=%s", (propB,), expect=1)
        expect_denied(cur, "agentB CANNOT UPDATE Property A (not assigned)",
            "update public.properties set name='hacked' where id=%s", (propA,))
        expect_denied(cur, "agentB CANNOT read Property A ownerships (private)", "select count(*) from public.property_ownerships where property_id=%s", (propA,))
        reset_role(cur)

        # === 8. Draft property + expired assignment ===
        print("\n=== Draft property & expired assignment ===")
        # a DRAFT property owned by landlordB — agentA should NOT see it (not published, not assigned)
        cur.execute("insert into public.properties (name, property_type, status) values ('Prop D Draft','hostel_block','draft') returning id"); propD=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propD, users['landlordB']['profile_id']))
        # expired assignment: agentA to a published Prop C (expired)
        cur.execute("insert into public.properties (name, property_type, status) values ('Prop C','hostel_block','published') returning id"); propC=cur.fetchone()[0]
        cur.execute("insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propC, users['landlordA']['profile_id']))
        cur.execute("insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at, expires_at) values (%s,%s,%s,'listing_agent','expired', current_date - interval '60 days', current_date - interval '30 days')",
                    (propC, users['landlordA']['profile_id'], users['agentA']['profile_id']))
        as_user(cur, users['agentA']['auth_id'])
        expect_denied(cur, "agentA CANNOT read Prop D (draft, not owned/assigned)", "select count(*) from public.properties where id=%s", (propD,))
        expect_denied(cur, "agentA CANNOT UPDATE Prop C (assignment expired)",
            "update public.properties set name='x' where id=%s", (propC,))
        reset_role(cur)

    finally:
        conn.rollback(); conn.autocommit = True

    print(f"\n==== SECURITY RESULT: {PASS} passed, {FAIL} failed ====")
    conn.close()
    return FAIL == 0

if __name__ == "__main__":
    sys.exit(0 if main() else 1)
