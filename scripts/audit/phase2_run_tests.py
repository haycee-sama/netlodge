#!/usr/bin/env python3
"""Phase 2 — Run the security test matrix programmatically.

Executes each verification query from phase2_verification_queries.sql and
reports PASS/FAIL with details.
"""
import sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

QUERY_FILE = "/home/z/my-project/download/migrations/phase2_identity/phase2_verification_queries.sql"


def parse_tests(sql):
    """Split the SQL file into individual TEST blocks by walking the \\echo markers."""
    lines = sql.split('\n')
    tests = []
    current_title = None
    current_lines = []
    for line in lines:
        m = re.match(r"\\echo '--- TEST (\d+): (.+?) ---'", line)
        if m:
            if current_title is not None and current_lines:
                tests.append((current_title, '\n'.join(current_lines)))
            current_title = f"TEST {m.group(1)}: {m.group(2)}"
            current_lines = []
        elif current_title is not None:
            # Skip psql meta-commands
            if line.strip().startswith('\\'):
                continue
            current_lines.append(line)
    if current_title is not None and current_lines:
        tests.append((current_title, '\n'.join(current_lines)))
    return tests


def run_query_get_result(cur, sql):
    """Run a query and return the single-row result text."""
    # Find the first select statement (the case-when ... end as result)
    cur.execute(sql)
    row = cur.fetchone()
    if row:
        return str(row[0]) if row[0] is not None else 'NULL'
    return 'NO ROW'


def main():
    conn = db_connect.connect(session_mode=True)
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    print()
    sql = open(QUERY_FILE).read()
    tests = parse_tests(sql)
    print(f"Found {len(tests)} tests in verification suite.\n")
    print("=" * 78)
    passed = 0
    failed = 0
    for title, query in tests:
        try:
            cur = conn.cursor()
            result = run_query_get_result(cur, query)
            cur.close()
            is_pass = result.startswith('PASS')
            mark = '✓' if is_pass else '✗'
            if is_pass:
                passed += 1
            else:
                failed += 1
            # Truncate result for display
            display = result if len(result) < 100 else result[:97] + '...'
            print(f"{mark} {title}")
            print(f"    {display}")
            print()
        except Exception as e:
            failed += 1
            print(f"✗ {title}")
            print(f"    ERROR: {e}\n")
            conn.rollback()
    print("=" * 78)
    print(f"RESULT: {passed}/{passed + failed} passed, {failed} failed")
    conn.close()
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
