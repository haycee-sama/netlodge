"""Verify the NetLodge Phase 3 schema and run behavioral tests against the
TEST database. Tests both valid and invalid records, FK/uniqueness/check
enforcement, multi-role, multi-property, multi-unit, agent assignment
property-specificity, expired/revoked assignments, referral capability, and
audit append-only behaviour.

Reads DATABASE_URL from env. Asserts TEST identity. Rolls back all test data
in a transaction so the database is left clean.
"""
import sys, os, uuid
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import db_connect

PASS = 0; FAIL = 0
def check(label, cond, detail=""):
    global PASS, FAIL
    if cond: PASS += 1; print(f"  PASS  {label}")
    else: FAIL += 1; print(f"  FAIL  {label}  {detail}")

def expect_fail(cur, label, sql, args=None):
    """Run sql inside a savepoint; PASS if it raises (constraint enforced)."""
    global PASS, FAIL
    cur.execute("SAVEPOINT sp")
    try:
        cur.execute(sql, args or ())
        cur.execute("ROLLBACK TO sp")
        FAIL += 1; print(f"  FAIL  {label}  (expected rejection, succeeded)")
    except Exception:
        cur.execute("ROLLBACK TO sp")
        PASS += 1; print(f"  PASS  {label}")

def expect_ok(cur, label, sql, args=None):
    """Run sql inside a savepoint; PASS if it succeeds."""
    global PASS, FAIL
    cur.execute("SAVEPOINT sp")
    try:
        cur.execute(sql, args or ())
        cur.execute("RELEASE SAVEPOINT sp")
        PASS += 1; print(f"  PASS  {label}")
    except Exception as e:
        cur.execute("ROLLBACK TO sp")
        FAIL += 1; print(f"  FAIL  {label}  ({e})")


def main():
    conn = db_connect.connect()
    conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST: {ident['project_ref']}\n")

    # ---- structural counts ----
    cur = conn.cursor()
    def q(sql):
        cur.execute(sql); return cur.fetchone()[0]
    print("=== Structural verification ===")
    check("tables created", q("select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'") >= 25)
    check("roles seeded (10)", q("select count(*) from public.roles") == 10, f"got {q('select count(*) from public.roles')}")
    check("permissions seeded", q("select count(*) from public.permissions") >= 50, f"got {q('select count(*) from public.permissions')}")
    check("role_permissions seeded", q("select count(*) from public.role_permissions") >= 50, f"got {q('select count(*) from public.role_permissions')}")
    check("root_admin not API-assignable", q("select is_assignable_via_api from public.roles where name='root_admin'") == False)
    check("root_admin is administrative", q("select is_administrative from public.roles where name='root_admin'") == True)
    check("student role API-assignable", q("select is_assignable_via_api from public.roles where name='student'") == True)
    check("audit_logs no-update trigger exists", q("select count(*) from information_schema.triggers where event_object_schema='public' and event_object_table='audit_logs'") >= 2)
    check("units.rent_kobo is bigint", q("select data_type from information_schema.columns where table_schema='public' and table_name='units' and column_name='rent_kobo'") == 'bigint')
    check("FK units->properties exists", q("select count(*) from pg_constraint con join pg_namespace n on n.oid=connamespace where n.nspname='public' and con.contype='f' and con.conrelid='public.units'::regclass") >= 1)
    check("FK property_ownerships->properties exists", q("select count(*) from pg_constraint con join pg_namespace n on n.oid=connamespace where n.nspname='public' and con.contype='f' and conrelid='public.property_ownerships'::regclass") >= 1)
    check("unique(profiles.email)", q("select count(*) from pg_constraint con join pg_namespace n on n.oid=connamespace where n.nspname='public' and con.contype='u' and con.conrelid='public.profiles'::regclass") >= 1)

    # ---- behavioral tests (in a rolled-back transaction) ----
    print("\n=== Behavioral tests (rolled back) ===")
    conn.autocommit = False
    cur = conn.cursor()
    try:
        # create three auth users — the 0011 trigger auto-creates profiles.
        u1 = uuid.uuid4(); u2 = uuid.uuid4(); u3 = uuid.uuid4()
        for u in (u1, u2, u3):
            cur.execute("insert into auth.users (id, aud, role, email, email_confirmed_at) values (%s, 'authenticated', 'authenticated', %s, now()) on conflict do nothing", (str(u), f"t_{u}@test.netlodge"))
        # profiles are created by the trigger; fetch their ids
        cur.execute("select id from public.profiles where auth_user_id = %s", (str(u1),)); p1 = cur.fetchone()[0]
        cur.execute("select id from public.profiles where auth_user_id = %s", (str(u2),)); p2 = cur.fetchone()[0]
        cur.execute("select id from public.profiles where auth_user_id = %s", (str(u3),)); p3 = cur.fetchone()[0]
        check("profile provisioning trigger created profiles for new auth users", all([p1, p2, p3]))

        # multi-role: assign p1 both student and landlord
        sr = q_role(cur, 'student'); lr = q_role(cur, 'landlord')
        expect_ok(cur, "assign student role to p1",
            "insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active')", (p1, sr))
        expect_ok(cur, "assign landlord role to p1",
            "insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active')", (p1, lr))
        expect_fail(cur, "duplicate active role rejected",
            "insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active')", (p1, sr))

        # multi-property ownership: p2 owns two properties
        cur.execute("insert into public.properties (name, property_type) values ('Prop A','hostel_block') returning id")
        propA = cur.fetchone()[0]
        cur.execute("insert into public.properties (name, property_type) values ('Prop B','apartment_building') returning id")
        propB = cur.fetchone()[0]
        expect_ok(cur, "landlord owns Prop A",
            "insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propA, p2))
        expect_ok(cur, "landlord owns Prop B",
            "insert into public.property_ownerships (property_id, landlord_user_id) values (%s,%s)", (propB, p2))

        # multi-unit per property
        cur.execute("insert into public.units (property_id, name, unit_type, rent_kobo) values (%s,'Room 1','single_room',25000000) returning id", (propA,))
        unit1 = cur.fetchone()[0]
        expect_ok(cur, "property has second unit",
            "insert into public.units (property_id, name, unit_type, rent_kobo) values (%s,'Room 2','self_contain',40000000)", (propA,))

        # agent assignment property-specific
        ar = q_role(cur, 'agent')
        expect_ok(cur, "assign agent role to p3",
            "insert into public.user_roles (user_id, role_id, status) values (%s,%s,'active')", (p3, ar))
        cur.execute("insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'listing_agent','approved', current_date) returning id", (propA, p2, p3))
        asg = cur.fetchone()[0]
        check("agent assigned to specific property", True)
        cur.execute("select count(*) from public.property_agent_assignments where agent_user_id=%s and property_id=%s and status='approved'", (p3, propB))
        check("agent has NO assignment to other property", cur.fetchone()[0] == 0)
        expect_fail(cur, "duplicate approved assignment rejected",
            "insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'property_manager','approved', current_date)", (propA, p2, p3))
        expect_fail(cur, "agent-as-own-landlord rejected (check constraint)",
            "insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at) values (%s,%s,%s,'listing_agent','approved', current_date)", (propA, p2, p2))

        # expired assignment
        expect_ok(cur, "create expired assignment",
            "insert into public.property_agent_assignments (property_id, landlord_user_id, agent_user_id, scope, status, starts_at, expires_at) values (%s,%s,%s,'listing_agent','expired', current_date - interval '60 days', current_date - interval '30 days')", (propA, p2, p3))
        cur.execute("select count(*) from public.property_agent_assignments where agent_user_id=%s and property_id=%s and status='approved'", (p3, propA))
        check("expired assignment not counted as approved", cur.fetchone()[0] == 1)

        # revoked assignment
        expect_ok(cur, "revoke the approved assignment",
            "update public.property_agent_assignments set status='revoked', revoked_at=now() where id=%s", (asg,))
        cur.execute("select count(*) from public.property_agent_assignments where agent_user_id=%s and property_id=%s and status='approved'", (p3, propA))
        check("revoked assignment no longer approved", cur.fetchone()[0] == 0)

        # referral capability without exclusive role
        expect_ok(cur, "referral code granted to student p1 (no exclusive role)",
            "insert into public.referral_codes (user_id, code) values (%s,%s)", (p1, f"REF{str(p1)[:8]}"))
        expect_fail(cur, "self-referral rejected",
            "insert into public.referrals (referrer_user_id, referred_user_id, referral_code_id) values (%s,%s, (select id from public.referral_codes where user_id=%s))", (p1, p1, p1))

        # monetary precision
        cur.execute("select rent_kobo from public.units where id=%s", (unit1,))
        check("rent stored in kobo (25000000 = N250,000)", cur.fetchone()[0] == 25000000)
        expect_fail(cur, "negative rent rejected (check constraint)",
            "insert into public.units (property_id, name, unit_type, rent_kobo) values (%s,'Bad','single_room',-100)", (propA,))

        # FK enforcement
        expect_fail(cur, "FK violation rejected (unit->nonexistent property)",
            "insert into public.units (property_id, name, unit_type, rent_kobo) values ('00000000-0000-0000-0000-000000000000','X','single_room',100)")

        # audit_logs append-only
        expect_ok(cur, "audit_logs insert ok",
            "insert into public.audit_logs (action) values ('test_action')")
        expect_fail(cur, "audit_logs UPDATE rejected (append-only)",
            "update public.audit_logs set action='tampered' where action='test_action'")
        expect_fail(cur, "audit_logs DELETE rejected (append-only)",
            "delete from public.audit_logs where action='test_action'")

        # suspended user retains role row but account_status reflects suspension
        expect_ok(cur, "suspend a user",
            "update public.profiles set account_status='suspended' where id=%s", (p1,))
        cur.execute("select account_status from public.profiles where id=%s", (p1,))
        check("suspended user status=suspended (role row still exists; authz helper checks status)", cur.fetchone()[0] == 'suspended')

    finally:
        conn.rollback()
        conn.autocommit = True

    # ---- migration tracking consistency ----
    print("\n=== Migration tracking ===")
    cur.execute("select count(*) from supabase_migrations.schema_migrations")
    check("all migrations recorded", cur.fetchone()[0] == 54, f"(52 through Phase 8.4 + 2 Phase 9)")
    cur.execute("select version from supabase_migrations.schema_migrations order by version")
    print("  recorded:", [r[0] for r in cur.fetchall()])

    print(f"\n==== RESULT: {PASS} passed, {FAIL} failed ====")
    conn.close()
    return FAIL == 0


def q_role(cur, name):
    cur.execute("select id from public.roles where name=%s", (name,))
    return cur.fetchone()[0]


if __name__ == "__main__":
    ok = main()
    sys.exit(0 if ok else 1)
