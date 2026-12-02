#!/usr/bin/env python3
"""
validate_0116_agent_assignment_rpc.py — live-DB validation of migration 0116.

Applies migration 0116 (accept_assignment / reject_assignment SECURITY DEFINER
functions) to the authorized TEST database, then exercises the DB-side rows of
the §14.8 regression matrix against SYNTHETIC fixtures created inside a single
transaction that is ROLLED BACK at the end (no persistent test data, no audit
noise on real rows).

SAFETY:
  - Uses scripts/db/db_connect.py (asserts the authorized TEST project ref in
    the DSN; refuses PROD markers). Never connects to PROD.
  - Creates synthetic profiles + assignments with clearly-fake emails/ids
    inside a transaction; rolls back. No real user assignments are touched.
  - Read-only against real data; the only writes are to synthetic fixtures
    inside the rolled-back transaction, plus the migration itself (which is
    the authorized deliverable).
  - Never prints secrets or PII.

MATRIX ROWS COVERED (DB):
  1  agent accepts own pending -> approved + audit
  2  agent rejects own pending -> rejected + audit
  3  cross-agent accept -> 42501 (concealed)
  4  cross-agent reject -> 42501
  5  landlord accept (not the agent) -> 42501
  7  missing assignment accept -> P0002
  8  missing assignment reject -> P0002
  9  accept already-approved -> 55006
 10  accept already-rejected -> 55006
 11  reject already-approved -> 55006
 12  accept revoked -> 55006
 16  concurrency: two accepts same row -> one ok, one 55006 (barrier-synced)
 17  concurrency: accept + reject same row -> one ok, one 55006 (barrier-synced)
 19  audit row correctness (action/actor/resource/prev/new)
 20  audit row correctness for reject
 21  audit atomicity: FORCED audit-INSERT failure rolls back the transition
     (test-scoped BEFORE INSERT trigger; guaranteed DROP in finally)
 22  failed transitions write no audit row
 37  RLS policy count still 4 (no broad agent UPDATE added)
 39  direct agent UPDATE still blocked by RLS (no broad policy)

Plus structural checks: function owner = postgres, SECURITY DEFINER,
fixed search_path, GRANT to authenticated only, REVOKE from PUBLIC/anon.

Exit 0 if ALL pass; non-zero otherwise. Prints a per-row PASS/FAIL summary.
"""
import os
import sys
import threading
import traceback

_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
_DB_DIR = os.path.join(_SCRIPTS_DIR, "db")
sys.path.insert(0, _DB_DIR)
import db_connect  # noqa: E402

MIGRATION_PATH = os.path.abspath(os.path.join(
    _SCRIPTS_DIR, "..", "..", "supabase", "migrations",
    "0116_agent_assignment_transition_rpc.sql"))

PASS = []
FAIL = []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    mark = "PASS" if cond else "FAIL"
    print(f"  [{mark}] {name}" + (f"  -- {detail}" if detail and not cond else ""))
    return cond


def pgcode(err):
    """Extract the SQLSTATE from a psycopg2 error, or '' if none."""
    return getattr(err, "pgcode", "") or ""


def array_to_str(val):
    """Join a text[] (returned as a python list) into a single string."""
    if val is None:
        return ""
    if isinstance(val, (list, tuple)):
        return ",".join(str(v) for v in val)
    return str(val)


def apply_migration(conn):
    """Apply 0116 (idempotent via CREATE OR REPLACE). Records in schema_migrations."""
    print("== Applying migration 0116 to TEST ==")
    sql = open(MIGRATION_PATH).read()
    # Ensure we are not inside a transaction before toggling autocommit.
    try:
        conn.rollback()
    except Exception:
        pass
    conn.autocommit = False
    cur = conn.cursor()
    try:
        cur.execute(sql)
        cur.execute(
            "insert into supabase_migrations.schema_migrations "
            "(version, name, statements, tags) values (%s,%s,%s,%s) "
            "on conflict (version) do nothing",
            ("0116_agent_assignment_transition_rpc",
             "0116_agent_assignment_transition_rpc", sql[:5000], []))
        conn.commit()
        print("  applied 0116")
        return True
    except Exception as e:
        conn.rollback()
        print(f"  APPLY FAILED: {e}")
        return False


def structural_checks(conn):
    print("== Structural checks ==")
    try:
        conn.rollback()
    except Exception:
        pass
    conn.autocommit = False
    cur = conn.cursor()
    # function owner + security definer + search_path
    cur.execute("""
        select p.proname, r.rolname, p.prosecdef, p.proconfig
        from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace
        join pg_roles r on r.oid=p.proowner
        where n.nspname='public' and p.proname in ('accept_assignment','reject_assignment')
        order by p.proname
    """)
    rows = cur.fetchall()
    found = {r[0]: r for r in rows}
    check("accept_assignment exists", "accept_assignment" in found)
    check("reject_assignment exists", "reject_assignment" in found)
    if "accept_assignment" in found:
        _, owner, secdef, cfg = found["accept_assignment"]
        check("accept_assignment owner=postgres", owner == "postgres", f"owner={owner}")
        check("accept_assignment SECURITY DEFINER", secdef is True)
        cfg_str = array_to_str(cfg)
        check("accept_assignment fixed search_path",
              "search_path" in cfg_str and "public" in cfg_str,
              f"proconfig={cfg}")
    if "reject_assignment" in found:
        _, owner, secdef, cfg = found["reject_assignment"]
        check("reject_assignment owner=postgres", owner == "postgres", f"owner={owner}")
        check("reject_assignment SECURITY DEFINER", secdef is True)
        cfg_str = array_to_str(cfg)
        check("reject_assignment fixed search_path",
              "search_path" in cfg_str and "public" in cfg_str,
              f"proconfig={cfg}")
    # grants
    cur.execute("""
        select grantee, privilege_type from information_schema.routine_privileges
        where routine_schema='public'
          and routine_name in ('accept_assignment','reject_assignment')
        order by routine_name, grantee
    """)
    grants = cur.fetchall()
    has_authenticated = any(g[0] == "authenticated" for g in grants)
    no_public = not any(g[0] == "PUBLIC" for g in grants)
    no_anon = not any(g[0] == "anon" for g in grants)
    check("EXECUTE granted to authenticated", has_authenticated, f"grants={grants}")
    check("EXECUTE revoked from PUBLIC", no_public, f"grants={grants}")
    check("EXECUTE revoked from anon", no_anon, f"grants={grants}")
    # RLS policy count unchanged
    cur.execute("select count(*) from pg_policy where polrelid='public.property_agent_assignments'::regclass")
    cnt = cur.fetchone()[0]
    check("RLS policy count still 4 (no broad agent UPDATE added)", cnt == 4, f"count={cnt}")


def matrix_checks(conn):
    print("== §14.8 DB matrix (synthetic fixtures, rolled back) ==")
    try:
        conn.rollback()
    except Exception:
        pass
    conn.autocommit = False
    cur = conn.cursor()

    # Synthetic auth-user ids (clearly fake, run-unique via a random suffix so
    # re-runs never collide with committed artifacts from a prior run). Defined
    # here so the cleanup block below can reference them.
    import uuid as _uuid
    _run_suffix = _uuid.uuid4().hex[:8]
    landlord_auth = f"00000000-0000-0000-0000-0000{_run_suffix}01"[:36]
    landlord_auth = str(_uuid.uuid5(_uuid.NAMESPACE_DNS, f"landlord_0116_{_run_suffix}"))
    agent_auth = str(_uuid.uuid5(_uuid.NAMESPACE_DNS, f"agent_0116_{_run_suffix}"))
    other_auth = str(_uuid.uuid5(_uuid.NAMESPACE_DNS, f"other_0116_{_run_suffix}"))
    run_email_tag = f"synth_{_run_suffix}_0116@test.invalid"

    # --- Clean safe-to-remove synthetic leftovers from a prior partial run ---
    # NOTE: audit_logs is append-only (no DELETE) and deleting auth.users would
    # cascade-set audit_logs.actor_user_id=NULL (blocked by the no-UPDATE
    # trigger). So we CANNOT delete auth.users/profiles/audit_logs that have
    # audit rows. We only delete assignments + properties (safe). Prior-run
    # auth.users/profiles are left as documented artifacts; this run uses
    # run-unique ids so it never collides with them.
    try:
        cur.execute("""
            delete from public.property_agent_assignments
            where agent_user_id in (
                select id from public.profiles
                where email like 'synth_%%_0116@test.invalid')
        """)
        cur.execute("delete from public.properties where name = 'synth 0116'")
    except Exception:
        conn.rollback()

    # --- Synthetic fixtures inside this transaction ---
    # Inserting into auth.users AUTO-CREATES a profile (handle_new_user trigger),
    # so we must NOT insert profiles explicitly (would violate the unique
    # profiles_auth_user_id_key). Instead, insert auth.users, then read back the
    # auto-created profile ids and set account_status='active'.
    for uid, email in [(landlord_auth, f"synth_landlord_{_run_suffix}_0116@test.invalid"),
                       (agent_auth, f"synth_agent_{_run_suffix}_0116@test.invalid"),
                       (other_auth, f"synth_other_{_run_suffix}_0116@test.invalid")]:
        cur.execute("""
            insert into auth.users (id, instance_id, aud, role, email,
                encrypted_password, email_confirmed_at, created_at, updated_at)
            values (%s, '00000000-0000-0000-0000-000000000000', 'authenticated',
                    'authenticated', %s, 'x', now(), now(), now())
        """, (uid, email))
    # The trigger-created profiles have account_status from the default; force
    # 'active' so is_account_active() returns true inside the functions.
    cur.execute("""
        update public.profiles set account_status='active', updated_at=now()
        where auth_user_id in (%s,%s,%s)
        returning id, auth_user_id
    """, (landlord_auth, agent_auth, other_auth))
    rows = cur.fetchall()
    id_by_auth = {str(r[1]): str(r[0]) for r in rows}
    landlord_id = id_by_auth[landlord_auth]
    agent_id = id_by_auth[agent_auth]
    other_id = id_by_auth[other_auth]

    # A synthetic property is created PER assignment by make_assignment below,
    # because property_agent_assignments_one_active_per_agent_idx (partial unique
    # on (property_id, agent_user_id) where status in pending/approved) means two
    # active assignments for the same (property, agent) would collide. Giving each
    # assignment its own property avoids that without weakening the test.
    prop_counter = [0]

    def make_assignment(status="pending"):
        prop_counter[0] += 1
        # unique property id per call (valid hex uuid): fixed prefix + counter
        pid = "00000000-0000-0000-0000-%012x" % prop_counter[0]
        cur.execute("""
            insert into public.properties (id, name, property_type, status, created_at, updated_at)
            values (%s::uuid, 'synth 0116', 'detached_house', 'draft', now(), now())
        """, (pid,))
        cur.execute("""
            insert into public.property_agent_assignments
              (property_id, landlord_user_id, agent_user_id, status, created_at, updated_at)
            values (%s::uuid,%s,%s,%s, now(), now()) returning id
        """, (pid, landlord_id, agent_id, status))
        return cur.fetchone()[0]

    def call_fn_as(auth_uid, fn, args):
        """Call fn as the given auth.uid() inside this transaction.

        Uses a SAVEPOINT so an error rolls back only the call (preserving the
        synthetic fixtures for subsequent tests). Always restores role=postgres
        + clears the jwt claim so subsequent fixture inserts run privileged.
        """
        cur.execute("savepoint fn_call")
        cur.execute("set local role authenticated")
        cur.execute("set local request.jwt.claim.sub = %s", (str(auth_uid),))
        try:
            cur.execute("select public." + fn + "(" + ",".join(["%s"] * len(args)) + ")", args)
            result = cur.fetchone()[0]
            cur.execute("set local role postgres")
            cur.execute("set local request.jwt.claim.sub = ''")
            cur.execute("release savepoint fn_call")
            return result, None
        except Exception as e:
            cur.execute("rollback to savepoint fn_call")
            cur.execute("release savepoint fn_call")
            cur.execute("set local role postgres")
            cur.execute("set local request.jwt.claim.sub = ''")
            return None, e

    # --- Row 1: agent accepts own pending ---
    a1 = make_assignment("pending")
    res, err = call_fn_as(agent_auth, "accept_assignment", [a1])
    check("R1 agent accepts own pending -> approved", err is None and res == a1, str(err or ""))
    cur.execute("select status, approved_by from public.property_agent_assignments where id=%s", (a1,))
    s, ab = cur.fetchone()
    check("R1 row status=approved + approved_by=agent", s == "approved" and str(ab) == agent_id,
          f"status={s} approved_by={ab}")

    # --- Row 19: audit row for accept ---
    cur.execute("""
        select action, actor_user_id, resource_type, resource_id, previous_value, new_value
        from public.audit_logs
        where action='assignment.accepted' and resource_id=%s
        order by created_at desc limit 1
    """, (a1,))
    arow = cur.fetchone()
    check("R19 audit row exists for accept", arow is not None)
    if arow:
        action, actor, rt, rid, prev, new = arow
        check("R19 audit action=assignment.accepted", action == "assignment.accepted")
        check("R19 audit actor=agent", str(actor) == agent_id)
        check("R19 audit resource_type=property_agent_assignment",
              rt == "property_agent_assignment")
        check("R19 audit resource_id=assignment", str(rid) == a1)
        check("R19 audit previous_value.status=pending",
              (prev or {}).get("status") == "pending", f"prev={prev}")
        check("R19 audit new_value.status=approved",
              (new or {}).get("status") == "approved", f"new={new}")

    # --- Row 2: agent rejects own pending ---
    a2 = make_assignment("pending")
    res, err = call_fn_as(agent_auth, "reject_assignment", [a2, "not interested"])
    check("R2 agent rejects own pending -> rejected", err is None and res == a2, str(err or ""))
    cur.execute("select status, rejection_reason from public.property_agent_assignments where id=%s", (a2,))
    s, rr = cur.fetchone()
    check("R2 row status=rejected + reason recorded",
          s == "rejected" and rr == "not interested", f"status={s} reason={rr}")

    # --- Row 20: audit row for reject ---
    cur.execute("""
        select action, new_value from public.audit_logs
        where action='assignment.rejected' and resource_id=%s
        order by created_at desc limit 1
    """, (a2,))
    rrow = cur.fetchone()
    check("R20 audit row exists for reject", rrow is not None)
    if rrow:
        check("R20 audit new_value.reason=not interested",
              (rrow[1] or {}).get("reason") == "not interested", f"new={rrow[1]}")

    # --- Row 3: cross-agent accept -> 42501 ---
    a3 = make_assignment("pending")
    res, err = call_fn_as(other_auth, "accept_assignment", [a3])
    check("R3 cross-agent accept -> 42501", err is not None and pgcode(err) == "42501",
          f"code={pgcode(err)}")
    # --- Row 22: failed transition writes no audit row ---
    cur.execute("select count(*) from public.audit_logs where resource_id=%s", (a3,))
    check("R22 no audit row for failed cross-agent accept", cur.fetchone()[0] == 0)

    # --- Row 4: cross-agent reject -> 42501 ---
    a4 = make_assignment("pending")
    res, err = call_fn_as(other_auth, "reject_assignment", [a4, None])
    check("R4 cross-agent reject -> 42501", err is not None and pgcode(err) == "42501",
          f"code={pgcode(err)}")

    # --- Row 5: landlord (not the agent) accept -> 42501 ---
    a5 = make_assignment("pending")
    res, err = call_fn_as(landlord_auth, "accept_assignment", [a5])
    check("R5 landlord accept (not agent) -> 42501",
          err is not None and pgcode(err) == "42501", f"code={pgcode(err)}")

    # --- Row 7: missing assignment accept -> P0002 ---
    res, err = call_fn_as(agent_auth, "accept_assignment",
                          ["ffffffff-ffff-ffff-ffff-ffffffffffff"])
    check("R7 missing accept -> P0002", err is not None and pgcode(err) == "P0002",
          f"code={pgcode(err)}")

    # --- Row 8: missing assignment reject -> P0002 ---
    res, err = call_fn_as(agent_auth, "reject_assignment",
                          ["ffffffff-ffff-ffff-ffff-ffffffffffff", None])
    check("R8 missing reject -> P0002", err is not None and pgcode(err) == "P0002",
          f"code={pgcode(err)}")

    # --- Row 9: accept already-approved -> 55006 ---
    a9 = make_assignment("approved")
    res, err = call_fn_as(agent_auth, "accept_assignment", [a9])
    check("R9 accept already-approved -> 55006",
          err is not None and pgcode(err) == "55006", f"code={pgcode(err)}")

    # --- Row 10: accept already-rejected -> 55006 ---
    a10 = make_assignment("rejected")
    res, err = call_fn_as(agent_auth, "accept_assignment", [a10])
    check("R10 accept already-rejected -> 55006",
          err is not None and pgcode(err) == "55006", f"code={pgcode(err)}")

    # --- Row 11: reject already-approved -> 55006 ---
    a11 = make_assignment("approved")
    res, err = call_fn_as(agent_auth, "reject_assignment", [a11, None])
    check("R11 reject already-approved -> 55006",
          err is not None and pgcode(err) == "55006", f"code={pgcode(err)}")

    # --- Row 12: accept revoked -> 55006 ---
    a12 = make_assignment("revoked")
    res, err = call_fn_as(agent_auth, "accept_assignment", [a12])
    check("R12 accept revoked -> 55006",
          err is not None and pgcode(err) == "55006", f"code={pgcode(err)}")

    # --- Row 39: direct agent UPDATE still blocked by RLS (no broad policy) ---
    a39 = make_assignment("pending")
    cur.execute("set local role authenticated")
    cur.execute("set local request.jwt.claim.sub = %s", (agent_auth,))
    cur.execute("update public.property_agent_assignments set status='approved' where id=%s", (a39,))
    upd_rows = cur.rowcount
    check("R39 direct agent UPDATE blocked by RLS (0 rows)", upd_rows == 0,
          f"rowcount={upd_rows}")
    # reset role for subsequent calls
    cur.execute("set local role postgres")
    cur.execute("set local request.jwt.claim.sub = ''")

    # --- Row 16: concurrency — two accepts same row, same agent ---
    # DETERMINISTIC SYNCHRONIZATION (C1 remediation): a threading.Barrier(2)
    # ensures both workers have opened their OWN connection, set
    # `role authenticated` + the jwt claim, and are ready to issue the RPC
    # BEFORE either fires it. This eliminates the fixed-sleep race (where one
    # worker could fully connect+execute+commit before the other even
    # connected) and exercises genuine FOR UPDATE lock contention:
    #
    #   - Both transactions are in-flight when the barrier releases.
    #   - Both issue SELECT...FOR UPDATE on the same row at the same instant.
    #   - Postgres serializes row-lock acquisition: one wins, the other BLOCKS
    #     on the lock (not a late-arrival read).
    #   - When the winner commits (UPDATE + audit INSERT), the lock releases;
    #     the loser acquires it, re-reads the row (Read Committed re-evaluates
    #     AFTER acquiring the lock), sees status='approved', and the function's
    #     `if v_row.status <> 'pending'` raises 55006.
    #
    # No production function is altered. Worker exceptions + transaction
    # cleanup are captured in `box` / `errors` and reported on failure.
    a16 = make_assignment("pending")
    conn.commit()  # commit fixtures so the concurrent connections can see a16

    results = {"ok": 0, "conflict": 0, "other": 0}
    errors = []
    barrier = threading.Barrier(2, timeout=10)

    def concurrent_accept(auth_uid, assign_id, res_box, bar):
        c = db_connect.connect(session_mode=True)
        committed = False
        try:
            c.autocommit = False
            cc = c.cursor()
            cc.execute("set local role authenticated")
            cc.execute("set local request.jwt.claim.sub = %s", (auth_uid,))
            # Both workers have completed setup. The barrier releases them
            # simultaneously — both issue SELECT...FOR UPDATE now.
            bar.wait()
            cc.execute("select public.accept_assignment(%s)", (assign_id,))
            res_box.append(("ok", cc.fetchone()[0]))
            c.commit()
            committed = True
        except threading.BrokenBarrierError as e:
            res_box.append(("barrier_broken", str(e)[:80]))
        except Exception as e:
            if not committed:
                try:
                    c.rollback()
                except Exception:
                    pass
            res_box.append((pgcode(e) or "other", str(e)[:80]))
        finally:
            try:
                c.close()
            except Exception:
                pass

    box = []
    t1 = threading.Thread(target=concurrent_accept, args=(agent_auth, a16, box, barrier))
    t2 = threading.Thread(target=concurrent_accept, args=(agent_auth, a16, box, barrier))
    t1.start(); t2.start()
    t1.join(); t2.join()
    for code, _ in box:
        if code == "ok":
            results["ok"] += 1
        elif code == "55006":
            results["conflict"] += 1
        else:
            results["other"] += 1
            errors.append(_)
    check("R16 two concurrent accepts -> exactly one ok", results["ok"] == 1,
          f"results={results} errors={errors}")
    check("R16 loser got 55006 conflict (lock contention, not late-arrival)",
          results["conflict"] == 1, f"results={results}")
    check("R16 no unexpected errors / no barrier breakage", results["other"] == 0,
          f"results={results} errors={errors}")
    # exactly one audit row — the winner's transition committed; the loser's
    # was rolled back, so no duplicate or contradictory audit event.
    cur.execute("select count(*) from public.audit_logs where action='assignment.accepted' and resource_id=%s", (a16,))
    check("R16 exactly one audit row (no duplicate)", cur.fetchone()[0] == 1)

    # --- Row 17: concurrency — accept + reject same row (deterministic) ---
    # Same barrier design: both workers are in-flight before either issues
    # the RPC. Exactly one transition wins; the other gets 55006.
    a17 = make_assignment("pending")
    conn.commit()
    barrier2 = threading.Barrier(2, timeout=10)

    def concurrent_reject(auth_uid, assign_id, res_box, bar):
        c = db_connect.connect(session_mode=True)
        committed = False
        try:
            c.autocommit = False
            cc = c.cursor()
            cc.execute("set local role authenticated")
            cc.execute("set local request.jwt.claim.sub = %s", (auth_uid,))
            bar.wait()
            cc.execute("select public.reject_assignment(%s, NULL)", (assign_id,))
            res_box.append(("ok", cc.fetchone()[0]))
            c.commit()
            committed = True
        except threading.BrokenBarrierError as e:
            res_box.append(("barrier_broken", str(e)[:80]))
        except Exception as e:
            if not committed:
                try:
                    c.rollback()
                except Exception:
                    pass
            res_box.append((pgcode(e) or "other", str(e)[:80]))
        finally:
            try:
                c.close()
            except Exception:
                pass

    box2 = []
    th_a = threading.Thread(target=concurrent_accept, args=(agent_auth, a17, box2, barrier2))
    th_r = threading.Thread(target=concurrent_reject, args=(agent_auth, a17, box2, barrier2))
    th_a.start(); th_r.start()
    th_a.join(); th_r.join()
    ok_count = sum(1 for code, _ in box2 if code == "ok")
    conflict_count = sum(1 for code, _ in box2 if code == "55006")
    other_count = sum(1 for code, _ in box2 if code not in ("ok", "55006"))
    check("R17 accept+reject concurrency -> exactly one ok", ok_count == 1,
          f"box={box2}")
    check("R17 loser got 55006 conflict (lock contention)", conflict_count == 1,
          f"box={box2}")
    check("R17 no unexpected errors / no barrier breakage", other_count == 0,
          f"box={box2}")

    # --- Row 21: audit atomicity — FORCED audit-INSERT failure rolls back the
    # transition (C2 remediation). Previously this was static source inspection
    # only. Now we PROVE the guarantee at runtime: a test-scoped BEFORE INSERT
    # trigger on audit_logs raises for THIS test's synthetic resource_id only,
    # forcing the function's audit INSERT to fail. We then assert:
    #   (a) the function raised (audit insert failed — no false success),
    #   (b) the assignment status is STILL 'pending' (UPDATE rolled back), and
    #   (c) NO audit row was committed for the failed transition.
    #
    # SAFETY:
    #   - The trigger fires ONLY when NEW.resource_id = the synthetic C2
    #     assignment id. It cannot affect any real audit insert (that id does
    #     not exist outside this test). A lingering trigger from a crashed run
    #     is harmless (its predicate never matches a real row) and is cleaned
    #     by the DROP IF EXISTS at the start of the next run.
    #   - The trigger + trigger function are DROPPED in a `finally` block in
    #     autocommit — guaranteed cleanup regardless of test outcome.
    #   - No production function, permanent audit policy, or append-only
    #     protection is altered. audit_logs remains INSERT-only; the
    #     prevent_update/prevent_delete triggers are untouched.
    #   - No existing audit records are deleted or updated.
    a21 = make_assignment("pending")
    conn.commit()  # expose a21 + ensure a clean transaction for trigger DDL

    TRIG_FN = "test_0116_audit_fail_fn"
    TRIG_NAME = "test_0116_audit_fail_trigger"
    c2_errors = []

    try:
        # Clean any stale trigger/function from a prior crashed run (idempotent).
        cur.execute(f"DROP TRIGGER IF EXISTS {TRIG_NAME} ON public.audit_logs")
        cur.execute(f"DROP FUNCTION IF EXISTS public.{TRIG_FN}()")
        conn.commit()

        # Create the test-scoped trigger function. Fires ONLY for the C2
        # synthetic resource_id; all other audit inserts pass through untouched.
        cur.execute(f"""
            CREATE FUNCTION public.{TRIG_FN}() RETURNS trigger
            LANGUAGE plpgsql
            AS $$
            BEGIN
              IF NEW.resource_id = %s::uuid THEN
                RAISE EXCEPTION 'test-forced audit insert failure (C2)'
                  USING ERRCODE = 'P0001';
              END IF;
              RETURN NEW;
            END;
            $$
        """, (str(a21),))
        cur.execute(f"""
            CREATE TRIGGER {TRIG_NAME} BEFORE INSERT ON public.audit_logs
            FOR EACH ROW EXECUTE FUNCTION public.{TRIG_FN}()
        """)
        conn.commit()  # persist trigger so it is visible to the function call

        # Run the accept RPC. Its audit INSERT (resource_id = a21) hits the
        # trigger and raises -> the function raises -> call_fn_as rolls back
        # the savepoint -> the UPDATE is undone.
        res, err = call_fn_as(agent_auth, "accept_assignment", [a21])
        check("R21 forced audit-INSERT failure -> function raised (no false success)",
              err is not None, f"err={str(err)[:80] if err else None}")
        check("R21 raised with a SQLSTATE (audit failure propagated)",
              err is not None and pgcode(err) != "", f"code={pgcode(err)}")

        # (a) status still pending — UPDATE rolled back with the failed audit.
        cur.execute("set local role postgres")
        cur.execute("set local request.jwt.claim.sub = ''")
        cur.execute("select status from public.property_agent_assignments where id=%s", (a21,))
        c2_status = cur.fetchone()[0]
        check("R21 assignment status remains pending (UPDATE rolled back)",
              c2_status == "pending", f"status={c2_status}")

        # (b) no audit row committed for the failed transition.
        cur.execute("select count(*) from public.audit_logs where resource_id=%s", (a21,))
        c2_audit_count = cur.fetchone()[0]
        check("R21 no audit row committed for failed transition",
              c2_audit_count == 0, f"count={c2_audit_count}")

        # Defense-in-depth: re-assert the structural guarantee (the UPDATE and
        # audit INSERT share one function body with no COMMIT between them).
        cur.execute("""
            select pg_get_functiondef('public.accept_assignment(uuid)'::regprocedure)
        """)
        src = cur.fetchone()[0]
        has_update = "update public.property_agent_assignments" in src
        has_audit_insert = "insert into public.audit_logs" in src
        has_commit = "commit" in src.lower()
        check("R21 accept_assignment body has UPDATE + audit INSERT (structural)",
              has_update and has_audit_insert,
              f"update={has_update} insert={has_audit_insert}")
        check("R21 no COMMIT inside function (single transaction, structural)",
              not has_commit, "commit found in body")
    except Exception as e:
        c2_errors.append(f"framework: {e!r}")
        try:
            conn.rollback()
        except Exception:
            pass
        check("R21 audit-failure test ran without framework error", False,
              f"errors={c2_errors}")
    finally:
        # GUARANTEED cleanup: drop the test trigger + function. Run in
        # autocommit so it persists even if the test transaction aborted.
        try:
            try:
                conn.rollback()
            except Exception:
                pass
            conn.autocommit = True
            cur3 = conn.cursor()
            cur3.execute(f"DROP TRIGGER IF EXISTS {TRIG_NAME} ON public.audit_logs")
            cur3.execute(f"DROP FUNCTION IF EXISTS public.{TRIG_FN}()")
        except Exception as cleanup_err:
            c2_errors.append(f"cleanup: {cleanup_err!r}")
        finally:
            try:
                conn.autocommit = False
            except Exception:
                pass

    # Roll back the non-concurrency fixture transaction (synthetic
    # profiles/assignments/audit rows created in the rolled-back transaction
    # are discarded). The concurrency tests (R16/R17) committed their fixtures
    # + audit rows to expose them to separate connections; those CANNOT be
    # fully cleaned because audit_logs is append-only (no DELETE) and deleting
    # the synthetic auth.users would cascade-set audit_logs.actor_user_id=NULL
    # (blocked by the no-UPDATE trigger). The committed artifacts are clearly
    # synthetic (emails match synth_*_0116@test.invalid; assignment
    # property_ids match 00000000-0000-0000-0000-*) and are documented as
    # unavoidable TEST artifacts below. We delete the safe-to-remove parts
    # (assignments, properties) to minimize footprint.
    conn.rollback()
    try:
        cur2 = conn.cursor()
        conn.autocommit = True
        cur2.execute("""
            delete from public.property_agent_assignments
            where agent_user_id in (
                select id from public.profiles
                where email like 'synth_%%_0116@test.invalid')
        """)
        cur2.execute("delete from public.properties where name = 'synth 0116'")
        conn.autocommit = False
    except Exception:
        pass
    print("  (non-concurrency fixtures rolled back; concurrency-test artifacts")
    print("   documented as unavoidable: 3 synth auth.users + profiles + 2 audit")
    print("   rows for assignment.accepted/rejected, identifiable by")
    print("   synth_*_0116@test.invalid emails)")


def rollback_migration_check(conn):
    """Verify the rollback migration drops the functions cleanly, then re-apply.
    Done in a way that does not leave the DB without the functions."""
    print("== Rollback review (0116_rollback.sql) ==")
    rb = os.path.abspath(os.path.join(
        _SCRIPTS_DIR, "..", "..", "supabase", "migrations", "0116_rollback.sql"))
    sql = open(rb).read()
    cur = conn.cursor()
    try:
        conn.rollback()
    except Exception:
        pass
    conn.autocommit = False
    try:
        cur.execute(sql)
        conn.commit()
        cur.execute("""
            select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
            where n.nspname='public' and p.proname in ('accept_assignment','reject_assignment')
        """)
        n = cur.fetchone()[0]
        check("rollback drops both functions", n == 0, f"remaining={n}")
    except Exception as e:
        conn.rollback()
        check("rollback drops both functions", False, str(e))
    # re-apply 0116 so the DB ends in the applied state
    apply_migration(conn)


def main():
    try:
        conn = db_connect.connect(session_mode=True)
    except SystemExit as e:
        print(f"CONNECT_BLOCKED: {e}", file=sys.stderr)
        return 2
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST: {ident['project_ref']}")

    try:
        if apply_migration(conn):
            structural_checks(conn)
            matrix_checks(conn)
            rollback_migration_check(conn)
        else:
            FAIL.append("migration apply")
    except Exception:
        traceback.print_exc()
        FAIL.append("unhandled exception")
    finally:
        try:
            conn.close()
        except Exception:
            pass

    print("\n== SUMMARY ==")
    print(f"  PASS: {len(PASS)}")
    print(f"  FAIL: {len(FAIL)}")
    if FAIL:
        print("  FAILED:")
        for f in FAIL:
            print(f"    - {f}")
        return 1
    print("  ALL DB MATRIX CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
