#!/usr/bin/env python3
"""Phase 3 — Run the security test suite (v3).

Each test is a single SELECT statement that returns a "result" column
containing "PASS — ..." or "FAIL — ...". The parser splits the SQL file
by test header comments (-- <ID>: <title>).
"""
import sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

QUERY_FILE = "/home/z/my-project/download/migrations/phase3_security/phase3_security_tests.sql"


def parse_tests(sql):
    """Split the SQL into test blocks by walking test header comments.

    A test header is a SQL comment line of the form:
        -- A1: anon cannot SELECT profiles
    """
    lines = sql.split('\n')
    tests = []
    current_id = None
    current_title = None
    current_lines = []
    in_dollar = False
    header_re = re.compile(r'^--\s*([A-F][0-9]+):\s*(.+?)\s*$')
    for line in lines:
        if not in_dollar:
            m = header_re.match(line)
            if m:
                if current_id is not None:
                    tests.append((current_id, current_title, '\n'.join(current_lines)))
                current_id = m.group(1)
                current_title = m.group(2)
                current_lines = []
                continue
        # Track dollar-quoted block boundaries (for any DO blocks we may add later)
        if re.search(r'\$\$', line) and not in_dollar:
            in_dollar = True
        elif re.search(r'\$\$', line) and in_dollar:
            in_dollar = False
        if current_id is None:
            continue
        current_lines.append(line)
    if current_id is not None:
        tests.append((current_id, current_title, '\n'.join(current_lines)))
    return tests


def split_statements(sql):
    """Split a multi-statement SQL block into individual statements,
    respecting $$ ... $$ blocks and semicolons inside string literals."""
    stmts = []
    current = []
    in_dollar = False
    dollar_tag = None
    for line in sql.split('\n'):
        if not in_dollar:
            # Detect start of dollar-quoted block
            m = re.search(r'\$(\w*)\$', line)
            if m:
                tag = m.group(1)
                rest = line[m.end():]
                if f'${tag}$' in rest:
                    # Single-line dollar block; treat as regular line
                    current.append(line)
                else:
                    in_dollar = True
                    dollar_tag = tag
                    current.append(line)
            else:
                stripped = line.strip()
                if stripped.endswith(';') and not stripped.startswith('--'):
                    current.append(line)
                    stmts.append('\n'.join(current))
                    current = []
                else:
                    current.append(line)
        else:
            current.append(line)
            if f'${dollar_tag}$' in line:
                in_dollar = False
                dollar_tag = None
                # If line ends with $$;, treat as statement terminator
                if line.rstrip().endswith('$$;'):
                    stmts.append('\n'.join(current))
                    current = []
    remainder = '\n'.join(current).strip()
    if remainder and not remainder.startswith('--'):
        stmts.append(remainder)
    return [s.strip() for s in stmts if s.strip() and not s.strip().startswith('--')]


def main():
    conn = db_connect.connect(session_mode=True)
    ident = db_connect.assert_test_db(conn)
    print(f"Connected to TEST DB: {ident['project_ref']}")
    print()
    sql = open(QUERY_FILE).read()
    tests = parse_tests(sql)
    print(f"Found {len(tests)} tests in Phase 3 security suite.\n")
    print("=" * 78)
    passed = 0
    failed = 0
    errors = 0
    failures_detail = []
    cur = conn.cursor()
    for tid, title, body in tests:
        result_text = None
        try:
            stmts = split_statements(body)
            last_result = None
            for stmt in stmts:
                cur.execute(stmt)
                if cur.description:
                    row = cur.fetchone()
                    if row:
                        last_result = str(row[0])
            result_text = last_result if last_result else 'NO RESULT'
            is_pass = result_text.startswith('PASS')
            mark = '✓' if is_pass else '✗'
            if is_pass:
                passed += 1
            else:
                failed += 1
                failures_detail.append((tid, title, result_text))
            display = result_text if len(result_text) < 110 else result_text[:107] + '...'
            print(f"{mark} {tid}: {title}")
            print(f"    {display}")
            print()
        except Exception as e:
            errors += 1
            failures_detail.append((tid, title, f'ERROR: {e}'))
            print(f"✗ {tid}: {title}")
            print(f"    ERROR: {str(e)[:200]}\n")
            conn.rollback()
    cur.close()
    print("=" * 78)
    print(f"RESULT: {passed}/{passed + failed + errors} passed, {failed} failed, {errors} errors")
    if failures_detail:
        print(f"\nFailures and errors:")
        for tid, title, r in failures_detail:
            print(f"  - {tid} ({title}): {r[:200]}")
    conn.close()
    return 0 if (failed + errors) == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
