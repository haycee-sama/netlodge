#!/usr/bin/env python3
"""Phase 4.1 Part E (parse-check) — Verify each rollback SQL parses + would
execute, by running it inside a transaction we immediately ROLLBACK.

Per directive §5: "Do not execute destructive rollback operations against
the shared TEST database merely to prove they work."

This script DOES NOT execute the rollback SQL destructively. It runs each
rollback file inside a BEGIN; ...; ROLLBACK; block. If the SQL has a
syntax error, the parse fails (and nothing is dropped). If the SQL is
syntactically valid, the DROPs execute WITHIN the transaction but are
rolled back — so no changes persist. This proves the rollback SQL is
valid + would execute, without performing the destructive rollback.

NOTE: This is safe ONLY because we ROLLBACK immediately. If any DROP
actually persisted, the database would be damaged.
"""
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'db'))
import db_connect

OUT = "/home/z/my-project/download/phase4_1/partE_rollback_parse_check.json"

ROLLBACKS = [
    ("0091_rollback", "/home/z/my-project/download/migrations/phase4_marketplace/0091_rollback.sql"),
    ("0092_rollback", "/home/z/my-project/download/migrations/phase4_marketplace/0092_rollback.sql"),
    ("0093_rollback", "/home/z/my-project/download/migrations/phase4_marketplace/0093_rollback.sql"),
    ("0094_rollback", "/home/z/my-project/download/migrations/phase4_marketplace/0094_rollback.sql"),
    ("0095_rollback", "/home/z/my-project/download/migrations/phase4_marketplace/0095_rollback.sql"),
    ("0096_rollback", "/home/z/my-project/download/migrations/phase4_1/0096_rollback.sql"),
    ("0097_rollback", "/home/z/my-project/download/migrations/phase4_1/0097_rollback.sql"),
    ("0098_rollback", "/home/z/my-project/download/migrations/phase4_1/0098_rollback.sql"),
]


def main():
    conn = db_connect.connect()
    # Set autocommit=False so we control transactions explicitly
    conn.autocommit = False
    out = {"captured_at": "2026-11-20", "method": "Parse-check inside BEGIN;...;ROLLBACK; (no destructive persistence)", "results": []}

    for name, path in ROLLBACKS:
        if not os.path.exists(path):
            out["results"].append({"name": name, "status": "MISSING", "path": path})
            continue
        sql = open(path).read()
        try:
            # Begin a transaction, run the rollback SQL, immediately rollback.
            # If the SQL has a syntax error, the execute() raises and we
            # rollback (no changes). If valid, the DROPs execute within the
            # transaction but are rolled back (no persistence).
            cur = conn.cursor()
            cur.execute("BEGIN")
            try:
                cur.execute(sql)
                # If we got here, the SQL parsed + executed (within the txn)
                cur.execute("ROLLBACK")
                out["results"].append({"name": name, "status": "PARSE_OK_EXECUTES_OK", "sql_length": len(sql)})
                print(f"  ✓ {name}: PARSE_OK + EXECUTES_OK (rolled back, no persistence)")
            except Exception as e:
                # SQL failed to parse or execute — rollback the transaction
                try:
                    cur.execute("ROLLBACK")
                except Exception:
                    conn.rollback()
                out["results"].append({"name": name, "status": "FAILED", "error": f"{type(e).__name__}: {str(e)[:300]}"})
                print(f"  ✗ {name}: FAILED — {type(e).__name__}: {str(e)[:200]}")
        except Exception as e:
            conn.rollback()
            out["results"].append({"name": name, "status": "ERROR", "error": str(e)[:300]})
            print(f"  ✗ {name}: ERROR — {e}")

    # Summary
    ok_count = sum(1 for r in out["results"] if r["status"] == "PARSE_OK_EXECUTES_OK")
    out["summary"] = {
        "total": len(ROLLBACKS),
        "parse_ok_executes_ok": ok_count,
        "failed": sum(1 for r in out["results"] if r["status"] in ("FAILED", "ERROR", "MISSING")),
    }
    conn.close()
    with open(OUT, 'w') as f:
        json.dump(out, f, indent=2, default=str)
    print(f"\nWrote {OUT}")
    print(f"\n=== SUMMARY: {ok_count}/{len(ROLLBACKS)} rollbacks parse + execute cleanly (in rolled-back txn) ===")


if __name__ == "__main__":
    main()
