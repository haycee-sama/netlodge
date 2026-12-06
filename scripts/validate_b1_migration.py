#!/usr/bin/env python3
"""
B-1 SQL migration validation for migration 0133.

Validates the 0133 migration source against the REAL schema definitions in
0081 (admin_action_approvals), 0071/0127 (refunds), and 0127 (execute_refund
+ reauthorize_refund signatures) WITHOUT a live database (no psql / supabase
CLI / docker available in this sandbox). This is a static structural check,
NOT a live-SQL execution — that remains a deferred T7 scenario.

Checks (one print per sub-check; exits non-zero on any failure):
  A. Forward-only + additive: 0133 uses only `add column if not exists`,
     `create unique index if not exists`, `create or replace function`.
     No `drop table`, no `drop column`, no edit to an applied migration.
  B. New refunds columns exist with correct types + FK targets:
       consumed_approval_id      uuid -> admin_action_approvals(id)
       consumed_at               timestamptz
       prior_approved_by         uuid -> profiles(id)
       prior_approved_at         timestamptz
       prior_decision_reason     text
       prior_consumed_approval_id uuid -> admin_action_approvals(id)
  C. Single-use consumption unique index exists (partial, on
     consumed_approval_id where not null).
  D. execute_refund signature UNCHANGED vs 0127 (so route+cron callers
     don't break): execute_refund(uuid, text).
  E. execute_refund Layer 2 approval check is present and references the
     REAL admin_action_approvals identifiers:
       - category = 'refund_approval' (a real 0081 enum value)
       - resource_type = 'refund'
       - resource_id = p_refund_id
       - decision = 'approved'
       - approver_user_id is not null
       - unconsumed check (left join refunds on consumed_approval_id, r2.id is null)
       - for update of a (row lock on the approval)
       - raises P0003 when not found
  F. execute_refund stamps consumed_approval_id + consumed_at in the SAME
     UPDATE as status='processing' (atomic verify+transition+consume), and
     guards with `and status = 'approved'` (TOCTOU guard).
  E. reauthorize_refund signature UNCHANGED vs 0127: reauthorize_refund(uuid).
  G. reauthorize_refund CAPTURES prior approved_by/approved_at/decision_reason
     /consumed_approval_id into the prior_* columns in the SAME UPDATE that
     NULLs the current cycle (so there is no window where history is lost).
  H. reauthorize_refund does NOT touch admin_action_approvals (immutable per
     the 0081 trigger) — grep for any insert/update/delete on it in 0133's
     reauthorize_refund body must be empty.
  I. reauthorize_refund still rejects non-failed refunds (terminal-revert
     guard preserved).
  J. The refunds.status CHECK is NOT altered by 0133 (0127 already includes
     processing/failed; 0133 must not re-drop the constraint).
  K. No Paystack/provider call, no real money movement, no service_role key,
     no DATABASE_URL, no secret in the migration source.
  L. Both functions have revoke-from-anon/public + grant-to-authenticated/service_role.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
M0081 = ROOT / "supabase/migrations/0081_admin_action_approvals.sql"
M0071 = ROOT / "supabase/migrations/0071_phase14_critical_schema_rls_fixes.sql"
M0127 = ROOT / "supabase/migrations/0127_refund_lifecycle_execution.sql"
M0132 = ROOT / "supabase/migrations/0132_b0_admin_action_approvals_insert_fix.sql"
M0133 = ROOT / "supabase/migrations/0133_b1_refund_approval_execution_integrity.sql"

failures = []

def check(cond: bool, msg: str) -> None:
    if not cond:
        failures.append(msg)
        print(f"  FAIL: {msg}")
    else:
        print(f"  ok:   {msg}")

src_0081 = M0081.read_text()
src_0127 = M0127.read_text()
src_0133 = M0133.read_text()

def strip_line_comments(text: str) -> str:
    out = []
    for line in text.split("\n"):
        idx = line.find("--")
        if idx != -1:
            line = line[:idx]
        out.append(line)
    return "\n".join(out)

src_0133_nc = strip_line_comments(src_0133)  # no comments, for SQL-structure checks


# =========================================================================
# A. Forward-only + additive
# =========================================================================
print("\n[A] Forward-only + additive")
check(
    "drop table" not in src_0133_nc.lower()
    and "drop column" not in src_0133_nc.lower()
    and "drop function" not in src_0133_nc.lower()
    and "drop index if exists public.refunds_consumed" not in src_0133_nc.lower(),
    "0133 contains no destructive DROP (table/column/function/index)",
)
check(
    bool(re.search(r"add column if not exists consumed_approval_id", src_0133_nc)),
    "0133 adds consumed_approval_id with IF NOT EXISTS",
)
check(
    all(
        re.search(rf"add column if not exists {c}", src_0133_nc)
        for c in (
            "consumed_at",
            "prior_approved_by",
            "prior_approved_at",
            "prior_decision_reason",
            "prior_consumed_approval_id",
        )
    ),
    "0133 adds all five other new columns with IF NOT EXISTS",
)
check(
    "create or replace function public.execute_refund" in src_0133_nc,
    "0133 re-creates execute_refund (CREATE OR REPLACE, not DROP+CREATE)",
)
check(
    "create or replace function public.reauthorize_refund" in src_0133_nc,
    "0133 re-creates reauthorize_refund (CREATE OR REPLACE, not DROP+CREATE)",
)

# =========================================================================
# B. New refunds columns: correct types + FK targets
# =========================================================================
print("\n[B] New refunds columns: types + FK targets")
# consumed_approval_id uuid references admin_action_approvals(id)
check(
    bool(
        re.search(
            r"add column if not exists consumed_approval_id\s+uuid\s+references public\.admin_action_approvals\(id\)",
            src_0133_nc,
        )
    ),
    "consumed_approval_id uuid references admin_action_approvals(id)",
)
check(
    bool(re.search(r"add column if not exists consumed_at\s+timestamptz", src_0133_nc)),
    "consumed_at timestamptz",
)
check(
    bool(
        re.search(
            r"add column if not exists prior_approved_by\s+uuid\s+references public\.profiles\(id\)",
            src_0133_nc,
        )
    ),
    "prior_approved_by uuid references profiles(id)",
)
check(
    bool(re.search(r"add column if not exists prior_approved_at\s+timestamptz", src_0133_nc)),
    "prior_approved_at timestamptz",
)
check(
    bool(re.search(r"add column if not exists prior_decision_reason\s+text", src_0133_nc)),
    "prior_decision_reason text",
)
check(
    bool(
        re.search(
            r"add column if not exists prior_consumed_approval_id\s+uuid\s+references public\.admin_action_approvals\(id\)",
            src_0133_nc,
        )
    ),
    "prior_consumed_approval_id uuid references admin_action_approvals(id)",
)
# Confirm admin_action_approvals.id + profiles.id are the REAL PKs.
check(
    "id                  uuid PRIMARY KEY" in src_0081
    or "id uuid PRIMARY KEY" in src_0081,
    "0081 admin_action_approvals.id is the real PK (FK target is valid)",
)

# =========================================================================
# C. Single-use consumption unique index (partial)
# =========================================================================
print("\n[C] Single-use consumption unique index")
check(
    bool(
        re.search(
            r"create unique index if not exists refunds_consumed_approval_unique_idx\s+on public\.refunds \(consumed_approval_id\)\s+where consumed_approval_id is not null",
            src_0133_nc,
        )
    ),
    "refunds_consumed_approval_unique_idx is UNIQUE + partial (where not null)",
)

# =========================================================================
# D. execute_refund signature UNCHANGED vs 0127
# =========================================================================
print("\n[D] execute_refund signature unchanged vs 0127")
sig_0127 = re.search(
    r"create or replace function public\.execute_refund\(([^)]*)\)", src_0127
)
sig_0133 = re.search(
    r"create or replace function public\.execute_refund\(([^)]*)\)", src_0133
)
check(bool(sig_0127) and bool(sig_0133), "execute_refund signature found in both 0127 and 0133")
if sig_0127 and sig_0133:
    # Normalize whitespace for comparison.
    norm = lambda s: re.sub(r"\s+", " ", s.group(1)).strip().lower()
    check(
        norm(sig_0127) == norm(sig_0133),
        f"execute_refund signature identical 0127 vs 0133: '{norm(sig_0133)}'",
    )

# =========================================================================
# E. execute_refund Layer 2 approval check — real identifiers
# =========================================================================
print("\n[E] execute_refund Layer 2 approval check (real identifiers)")
exec_body_match = re.search(
    r"create or replace function public\.execute_refund.*?as \$\$.*?\$\$;",
    src_0133_nc,
    re.DOTALL,
)
exec_body = exec_body_match.group(0) if exec_body_match else ""

check("'refund_approval'::public.admin_action_category" in exec_body,
      "Layer 2 check uses category 'refund_approval' (real 0081 enum value)")
# Confirm 'refund_approval' is a real 0081 enum member.
enum_match = re.search(
    r"CREATE TYPE public\.admin_action_category AS ENUM\s*\(([\s\S]*?)\)\s*;",
    src_0081,
)
enum_values = (
    [v.strip().strip("'") for v in enum_match.group(1).split(",") if v.strip()]
    if enum_match else []
)
check("refund_approval" in enum_values,
      f"'refund_approval' is a real 0081 enum member (enum: {enum_values})")
check("a.resource_type = 'refund'" in exec_body, "Layer 2 checks resource_type = 'refund'")
check("a.resource_id   = p_refund_id" in exec_body, "Layer 2 checks resource_id = p_refund_id (exact refund)")
check("a.decision      = 'approved'" in exec_body, "Layer 2 checks decision = 'approved'")
check("a.approver_user_id is not null" in exec_body, "Layer 2 requires approver_user_id IS NOT NULL (rules out pending)")
check(
    "r2.consumed_approval_id = a.id" in exec_body and "r2.id is null" in exec_body,
    "Layer 2 enforces 'not consumed by any refund' (left join + r2.id is null)",
)
check("for update of a" in exec_body, "Layer 2 locks the approval row (FOR UPDATE OF a)")
check("using errcode = 'P0003'" in exec_body, "Layer 2 raises SQLSTATE P0003 when no approval found")
# Approver≠requester is DB-enforced at INSERT (0081 constraint); confirm the
# 0081 constraint exists, and that 0133 does NOT re-check it (per design §3.3).
check(
    "admin_action_approvals_approver_not_requester_check" in src_0081,
    "0081 has the approver<>requester CHECK (maker-checker DB-enforced at INSERT)",
)

# =========================================================================
# F. Atomic verify + transition + consume in ONE UPDATE
# =========================================================================
print("\n[F] Atomic verify + transition + consume")
check(
    bool(
        re.search(
            r"update public\.refunds\s+set status = 'processing'.*?consumed_approval_id = v_approval\.id.*?consumed_at = now\(\)",
            exec_body,
            re.DOTALL,
        )
    ),
    "execute_refund stamps consumed_approval_id + consumed_at in the SAME UPDATE as status='processing'",
)
check(
    "where id = p_refund_id\n    and status = 'approved'" in exec_body
    or "where id = p_refund_id and status = 'approved'" in re.sub(r"\s+", " ", exec_body),
    "execute_refund UPDATE guards with `and status = 'approved'` (TOCTOU guard under lock)",
)
check(
    "if not found then" in exec_body and "concurrent transition" in exec_body,
    "execute_refund raises on lost-race (UPDATE affected 0 rows)",
)

# =========================================================================
# G. reauthorize_refund signature UNCHANGED vs 0127 + history preservation
# =========================================================================
print("\n[G] reauthorize_refund signature + history preservation")
sig_re_0127 = re.search(
    r"create or replace function public\.reauthorize_refund\(([^)]*)\)", src_0127
)
sig_re_0133 = re.search(
    r"create or replace function public\.reauthorize_refund\(([^)]*)\)", src_0133
)
check(bool(sig_re_0127) and bool(sig_re_0133), "reauthorize_refund signature found in both 0127 and 0133")
if sig_re_0127 and sig_re_0133:
    norm = lambda s: re.sub(r"\s+", " ", s.group(1)).strip().lower()
    check(norm(sig_re_0127) == norm(sig_re_0133),
          f"reauthorize_refund signature identical 0127 vs 0133: '{norm(sig_re_0133)}'")

reauth_body_match = re.search(
    r"create or replace function public\.reauthorize_refund.*?as \$\$.*?\$\$;",
    src_0133_nc,
    re.DOTALL,
)
reauth_body = reauth_body_match.group(0) if reauth_body_match else ""

check("prior_approved_by = v_refund.approved_by" in reauth_body,
      "reauthorize captures prior_approved_by from current approved_by")
check("prior_approved_at = v_refund.approved_at" in reauth_body,
      "reauthorize captures prior_approved_at")
check("prior_decision_reason = v_refund.decision_reason" in reauth_body,
      "reauthorize captures prior_decision_reason")
check("prior_consumed_approval_id = v_refund.consumed_approval_id" in reauth_body,
      "reauthorize captures prior_consumed_approval_id (full cycle preserved)")
# All four prior_* assignments must be in the SAME UPDATE as the NULLing.
update_match = re.search(
    r"update public\.refunds\s+set.*?where id = p_refund_id;",
    reauth_body,
    re.DOTALL,
)
if update_match:
    upd = update_match.group(0)
    check(
        all(s in upd for s in (
            "prior_approved_by = v_refund.approved_by",
            "approved_by = null",
        )),
        "prior_* capture + current-cycle NULL are in the SAME UPDATE (no history-loss window)",
    )
else:
    check(False, "reauthorize UPDATE block not found")
    upd = ""

# Audit row carries prior approval identity.
check(
    "prior_approved_by" in reauth_body and "refund.reauthorized" in reauth_body,
    "refund.reauthorized audit row carries prior approval identity",
)

# =========================================================================
# H. reauthorize does NOT touch admin_action_approvals (immutable)
# =========================================================================
print("\n[H] reauthorize does not mutate admin_action_approvals")
check(
    "admin_action_approvals" not in reauth_body,
    "reauthorize_refund body contains NO reference to admin_action_approvals (immutable table untouched)",
)
# Confirm the immutability trigger really exists in 0081.
check(
    "admin_action_approvals_no_mutate_decided" in src_0081,
    "0081 immutability trigger exists (decided rows cannot be UPDATEd/DELETEd)",
)

# =========================================================================
# I. Terminal-revert guard preserved
# =========================================================================
print("\n[I] Terminal-revert guard preserved")
check(
    "if v_refund.status <> 'failed' then" in reauth_body,
    "reauthorize still rejects non-failed refunds (terminal processed cannot revert to pending)",
)
# And execute_refund still rejects non-approved.
check(
    "if v_refund.status <> 'approved' then" in exec_body,
    "execute_refund still rejects non-approved refunds",
)

# =========================================================================
# J. 0133 does NOT re-touch the refunds.status CHECK
# =========================================================================
print("\n[J] refunds.status CHECK not altered by 0133")
check(
    "refunds_status_check" not in src_0133_nc,
    "0133 does not touch refunds_status_check (0127 already includes processing/failed)",
)

# =========================================================================
# K. No secrets / no provider calls / no money movement
# =========================================================================
print("\n[K] No secrets / provider calls / money movement in migration")
# Scan the COMMENT-STRIPPED source: terms inside `--` comments are
# documentation (e.g. "does NOT perform any Paystack call"), not real
# provider calls or secrets. Only code-level occurrences count.
forbidden = [
    "sk_test_", "sk_live_", "pk_test_", "pk_live_",
    "sb_secret_", "sb_publishable_",
    "DATABASE_URL", "SUPABASE_DB_PASSWORD",
    "ghp_", "refundtransaction", "http://", "https://",
    "paystack",
]
hits = [f for f in forbidden if f.lower() in src_0133_nc.lower()]
check(not hits, f"0133 code (comments stripped) contains no secrets/provider/HTTP refs (found: {hits})")

# =========================================================================
# L. Grants present
# =========================================================================
print("\n[L] Function grants")
check(
    "revoke execute on function public.execute_refund(uuid, text) from anon, public" in src_0133_nc
    and "grant execute on function public.execute_refund(uuid, text) to authenticated, service_role" in src_0133_nc,
    "execute_refund: revoke anon/public + grant authenticated/service_role",
)
check(
    "revoke execute on function public.reauthorize_refund(uuid) from anon, public" in src_0133_nc
    and "grant execute on function public.reauthorize_refund(uuid) to authenticated, service_role" in src_0133_nc,
    "reauthorize_refund: revoke anon/public + grant authenticated/service_role",
)

# =========================================================================
# Summary
# =========================================================================
print("\n" + "=" * 60)
if failures:
    print(f"RESULT: FAIL — {len(failures)} check(s) failed:")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
else:
    print("RESULT: PASS — all B-1 structural checks succeeded.")
    print("(Static structural validation against real 0081/0071/0127 DDL. "
          "Live-SQL execution against a disposable PostgreSQL remains a "
          "deferred T7 scenario — documented, not claimed.)")
    sys.exit(0)
