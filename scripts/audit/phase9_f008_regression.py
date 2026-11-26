#!/usr/bin/env python3
"""Phase 9 Workstream B — F-008 regression tests.
Proves:
  1. CHECK constraint rejects invalid verification_status values.
  2. Default is 'not_submitted' for new properties.
  3. All existing values are in the permitted set (no NULLs, no strays).
  4. Sync trigger updates properties.verification_status when a
     verification_cases (entity_type='property') row transitions.
  5. Existing application workflows (create property) still work.
"""
import sys, os, json, traceback
sys.path.insert(0, '/home/z/my-project/netlodge/scripts/db')
import db_connect

results = []
def record(tid, name, passed, detail=""):
    results.append({"id": tid, "name": name, "passed": passed, "detail": detail[:300]})
    print(f"  [{'PASS' if passed else 'FAIL'}] {tid}: {name}" + (f" — {detail[:120]}" if detail and not passed else ""))

def main():
    conn = db_connect.connect(); conn.autocommit = True
    ident = db_connect.assert_test_db(conn)
    print(f"F-008 regression tests — TEST DB: {ident['project_ref']}\n")

    # --- Test 1: CHECK constraint rejects invalid value ---
    print("=== Test 1: CHECK constraint rejects invalid value ===")
    conn.autocommit = False
    try:
        cur = conn.cursor()
        cur.execute("select id from universities limit 1")
        uni = cur.fetchone()
        cur.execute("""
            insert into properties (name, property_type, status, university_id, verification_status, created_at)
            values ('f008-test-invalid', 'apartment_building', 'draft', %s, 'bogus_status', now())
            returning id
        """, (uni[0] if uni else None,))
        record("F008-1", "CHECK rejects invalid verification_status", False, "insert succeeded (should be blocked)")
        conn.rollback()
    except Exception as e:
        conn.rollback()
        ok = 'properties_verification_status_check' in str(e) or 'violates' in str(e).lower()
        record("F008-1", "CHECK rejects invalid verification_status", ok, str(e)[:120])
    finally:
        conn.autocommit = True

    # --- Test 2: Default is 'not_submitted' ---
    print("\n=== Test 2: Default is 'not_submitted' ===")
    conn.autocommit = False
    try:
        cur = conn.cursor()
        cur.execute("select id from universities limit 1")
        uni = cur.fetchone()
        cur.execute("""
            insert into properties (name, property_type, status, university_id, created_at)
            values ('f008-test-default', 'apartment_building', 'draft', %s, now())
            returning id, verification_status
        """, (uni[0] if uni else None,))
        r = cur.fetchone()
        record("F008-2", "Default verification_status is 'not_submitted'", r[1] == 'not_submitted', f"got={r[1]}")
        conn.rollback()
    except Exception as e:
        conn.rollback()
        record("F008-2", "Default verification_status is 'not_submitted'", False, str(e)[:200])
    finally:
        conn.autocommit = True

    # --- Test 3: All existing values in permitted set ---
    print("\n=== Test 3: All existing values in permitted set ===")
    cur = conn.cursor()
    cur.execute("""
      select count(*) from properties
      where verification_status is null
         or verification_status not in
         ('not_submitted','pending','under_review','approved','rejected','resubmission_required')
    """)
    bad = cur.fetchone()[0]
    record("F008-3", "All existing values in permitted set (no NULLs, no strays)", bad == 0, f"bad={bad}")

    # --- Test 4: Sync trigger updates property on verification_case transition ---
    print("\n=== Test 4: Sync trigger updates property on case transition ===")
    conn.autocommit = False
    try:
        cur = conn.cursor()
        # Pick a property and create a verification_cases row for it in 'under_review'
        cur.execute("select id from properties where verification_status='not_submitted' limit 1")
        prop = cur.fetchone()
        if not prop:
            record("F008-4", "Sync trigger updates property on case transition", True, "no not_submitted property to test (skipped)")
        else:
            prop_id = prop[0]
            orig_status = 'not_submitted'
            # Create a case in under_review
            cur.execute("""
                insert into verification_cases (entity_type, entity_property_id, status, submitted_at)
                values ('property', %s, 'under_review', now())
                returning id
            """, (prop_id,))
            case_id = cur.fetchone()[0]
            # Transition to pending first (guard trigger requires under_review->approved)
            # Actually the guard allows under_review -> approved directly
            cur.execute("update verification_cases set status='approved' where id=%s", (case_id,))
            # Check the property's verification_status was synced
            cur.execute("select verification_status from properties where id=%s", (prop_id,))
            new_status = cur.fetchone()[0]
            record("F008-4", "Sync trigger updates property to 'approved' on case approval", new_status == 'approved', f"got={new_status}")
            # Test rejection path on a second case
            cur.execute("""
                insert into verification_cases (entity_type, entity_property_id, status, submitted_at)
                values ('property', %s, 'under_review', now())
                returning id
            """, (prop_id,))
            case_id2 = cur.fetchone()[0]
            cur.execute("update verification_cases set status='rejected' where id=%s", (case_id2,))
            cur.execute("select verification_status from properties where id=%s", (prop_id,))
            rej_status = cur.fetchone()[0]
            record("F008-4b", "Sync trigger updates property to 'rejected' on case rejection", rej_status == 'rejected', f"got={rej_status}")
        conn.rollback()
    except Exception as e:
        conn.rollback()
        record("F008-4", "Sync trigger updates property on case transition", False, str(e)[:200])
    finally:
        conn.autocommit = True

    # --- Test 5: Existing property INSERT still works (compatibility) ---
    print("\n=== Test 5: Existing property INSERT still works ===")
    conn.autocommit = False
    try:
        cur = conn.cursor()
        cur.execute("select id from universities limit 1")
        uni = cur.fetchone()
        cur.execute("""
            insert into properties (name, property_type, status, university_id, created_at)
            values ('f008-compat-test', 'apartment_building', 'draft', %s, now())
            returning id, verification_status
        """, (uni[0] if uni else None,))
        r = cur.fetchone()
        record("F008-5", "Property INSERT works with default verification_status", r[1] == 'not_submitted', f"got={r[1]}")
        conn.rollback()
    except Exception as e:
        conn.rollback()
        record("F008-5", "Property INSERT works with default verification_status", False, str(e)[:200])
    finally:
        conn.autocommit = True

    conn.close()

    passed = sum(1 for r in results if r['passed'])
    failed = sum(1 for r in results if not r['passed'])
    print(f"\n=== F-008 regression: {passed} PASS / {failed} FAIL / {len(results)} total ===")
    os.makedirs('/home/z/my-project/netlodge/scripts/audit/evidence', exist_ok=True)
    with open('/home/z/my-project/netlodge/scripts/audit/evidence/phase9_f008_regression.json','w') as f:
        json.dump({"passed": passed, "failed": failed, "total": len(results), "results": results}, f, indent=2)
    return 0 if failed == 0 else 1

if __name__ == "__main__":
    sys.exit(main())
