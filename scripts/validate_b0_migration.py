#!/usr/bin/env python3
"""
B-0 SQL migration validation for migration 0132.

Validates the migration source against the real 0081 schema definition WITHOUT
a live database (no psql / supabase CLI / docker available in this sandbox).
This is a static structural check, NOT a live-SQL execution — that remains a
deferred T7 scenario.

Checks:
  1. The 0130 defects are gone: no `action_type`, `reason`, `refund_approve`,
     `payout_approve`, or `on conflict` in the 0132 INSERTs.
  2. The 0132 corrections are present: `category`, `refund_approval`,
     `payout_approval`, `request_reason`, `decision_reason`, `correlation_id`,
     `request_payload`.
  3. The B-0.2 fail-closed guard is present in approve_refund_request.
  4. The migration is forward-only + idempotent (uses `create or replace
     function`, no `alter table`, no `drop`).
  5. Both functions are re-created and the EXECUTE grants are re-affirmed.
  6. Every NOT NULL column without a default in 0081 is supplied by both
     INSERTs (cross-referenced against the real 0081 CREATE TABLE body).
  7. The category values used are real members of the 0081 admin_action_category
     enum.

Exits non-zero on any failure.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
M0081 = ROOT / "supabase/migrations/0081_admin_action_approvals.sql"
M0132 = ROOT / "supabase/migrations/0132_b0_admin_action_approvals_insert_fix.sql"

failures = []

def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(msg)
        print(f"  FAIL: {msg}")
    else:
        print(f"  ok:   {msg}")

src_0081 = M0081.read_text()
src_0132 = M0132.read_text()

# Strip SQL line comments (-- ...) for the substring checks, so the checks
# look at actual SQL, not at the comments that document the defects being
# fixed. (Block comments /* */ are not used in these migrations.)
def strip_line_comments(text: str) -> str:
    out = []
    for line in text.split("\n"):
        # Remove everything after `--` (but not inside a string literal; these
        # migrations have no `--` inside string literals).
        idx = line.find("--")
        if idx != -1:
            line = line[:idx]
        out.append(line)
    return "\n".join(out)

sql_0132 = strip_line_comments(src_0132)

print("=== 1. 0130 defects are gone from 0132 (SQL only, comments stripped) ===")
check("action_type" not in sql_0132, "no `action_type` column reference in SQL")
check("'refund_approve'" not in sql_0132, "no invalid enum value 'refund_approve' in SQL")
check("'payout_approve'" not in sql_0132, "no invalid enum value 'payout_approve' in SQL")
# The bare word `reason` as a column name (not the word in comments) — check
# the INSERT column lists specifically. Use the comment-stripped SQL.
inserts = re.findall(
    r"insert into public\.admin_action_approvals\s*\(([\s\S]*?)\)\s*values",
    sql_0132,
)
check(len(inserts) == 2, f"exactly 2 admin_action_approvals INSERTs found (got {len(inserts)})")
for i, cols_text in enumerate(inserts, 1):
    cols = [c.strip().replace(",", "").strip() for c in cols_text.split("\n")]
    cols = [c for c in cols if c and not c.startswith("--")]
    # split on commas properly
    flat = re.split(r",", cols_text)
    cols = [c.strip() for c in flat if c.strip() and not c.strip().startswith("--")]
    check("reason" not in cols, f"INSERT #{i}: no bare `reason` column")
    check("action_type" not in cols, f"INSERT #{i}: no `action_type` column")
    check("category" in cols, f"INSERT #{i}: has `category` column")
    check("request_reason" in cols, f"INSERT #{i}: has `request_reason` column")
    check("decision_reason" in cols, f"INSERT #{i}: has `decision_reason` column")
    check("request_payload" in cols, f"INSERT #{i}: has `request_payload` column")
    check("correlation_id" in cols, f"INSERT #{i}: has `correlation_id` column")

print("\n=== 2. no `on conflict` in 0132 (SQL only) ===")
check("on conflict" not in sql_0132.lower(), "no `on conflict` clause in SQL (removed no-op)")

print("\n=== 3. B-0.2 fail-closed guard present (SQL only) ===")
check(
    "requested_by is null" in sql_0132.lower(),
    "approve_refund_request has a `requested_by IS NULL` guard",
)
check(
    "system-refund approval policy is undecided" in sql_0132.lower()
    or "system_refund" in sql_0132.lower()
    or "D-7" in sql_0132,
    "guard message references the undecided D-7 policy",
)

print("\n=== 4. forward-only + idempotent (SQL only) ===")
check("create or replace function public.approve_refund_request" in sql_0132,
      "uses `create or replace function` for approve_refund_request")
check("create or replace function public.approve_payout_request" in sql_0132,
      "uses `create or replace function` for approve_payout_request")
check(not re.search(r"\balter table\b", sql_0132, re.I), "no `alter table` (no schema change)")
check(not re.search(r"\bdrop\b", sql_0132, re.I), "no destructive `drop`")

print("\n=== 5. grants re-affirmed (SQL only) ===")
check("grant execute on function public.approve_refund_request" in sql_0132,
      "EXECUTE grant re-affirmed for approve_refund_request")
check("grant execute on function public.approve_payout_request" in sql_0132,
      "EXECUTE grant re-affirmed for approve_payout_request")
check("revoke execute on function public.approve_refund_request" in sql_0132,
      "EXECUTE revoked from anon/public for approve_refund_request")
check("revoke execute on function public.approve_payout_request" in sql_0132,
      "EXECUTE revoked from anon/public for approve_payout_request")

print("\n=== 6. NOT NULL no-default columns from 0081 are all supplied ===")
# Parse the 0081 CREATE TABLE body for columns.
start = src_0081.index("CREATE TABLE IF NOT EXISTS public.admin_action_approvals")
open_p = src_0081.index("(", start)
close_p = src_0081.index("\n);", open_p)
body = src_0081[open_p + 1: close_p]
real_cols = []
for raw in body.split("\n"):
    line = raw.strip().rstrip(",")
    if not line or line.startswith("--"):
        continue
    if re.match(r"^(constraint|primary key|check|unique)\b", line, re.I):
        continue
    m = re.match(r"^(\w+)\s+(.+)$", line)
    if not m:
        continue
    name = m.group(1)
    rest = m.group(2).lower()
    real_cols.append({
        "name": name,
        "not_null": "not null" in rest,
        "has_default": "default" in rest,
    })
required = [c["name"] for c in real_cols if c["not_null"] and not c["has_default"]]
print(f"  0081 NOT NULL no-default columns: {required}")
all_insert_cols = set()
for cols_text in inserts:
    flat = re.split(r",", cols_text)
    for c in flat:
        c = c.strip()
        if c and not c.startswith("--"):
            all_insert_cols.add(c)
for req in required:
    check(req in all_insert_cols, f"required column `{req}` is supplied by the INSERTs")

print("\n=== 7. category values are real enum members (SQL only) ===")
em = re.search(r"CREATE TYPE public\.admin_action_category AS ENUM\s*\(([\s\S]*?)\)\s*;", src_0081)
enum_values = [v.strip().strip("'") for v in em.group(1).split(",") if v.strip()]
print(f"  0081 enum values: {enum_values}")
for ev in ["refund_approval", "payout_approval"]:
    check(ev in enum_values, f"`{ev}` is a real enum member")
# confirm 0132 uses exactly these two
check("'refund_approval'::public.admin_action_category" in sql_0132,
      "0132 casts `refund_approval` to the enum type")
check("'payout_approval'::public.admin_action_category" in sql_0132,
      "0132 casts `payout_approval` to the enum type")

print("\n=== SUMMARY ===")
if failures:
    print(f"{len(failures)} FAILURE(S):")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
else:
    print("ALL SQL VALIDATION CHECKS PASSED")
    sys.exit(0)
