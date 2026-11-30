# API-2 Batch 3.1 — Close M-A4 and M-A5 Acceptance Risks

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 3.1 — focused remediation of the two issues exposed during Batch 3
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `b143e41069983342914ebc4f3c112c0250af0ba7` (API-2 Batch 3)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (M-audit cluster)

## Scope

Batch 3 closed the M-swallow and M-audit clusters, but its own verification exposed two acceptance risks that Batch 3 deferred:

- **M-A4** — Batch 3 added error checks on the `verification_cases.update` + profile-table `update` in the reject/request-correction routes. This correctly surfaced a latent state-machine bug: those routes accepted `pending` cases, but the DB trigger only permits `under_review → rejected | resubmission_required`. The Batch 3 error-check fix returned 500 for a `pending` reject/correction (previously the swallow hid this as a silent stale-state). The admin live HTTP suite went 20/0 → 18/2.
- **M-A5** — Batch 3 added error checks on the post-Paystack-init stamp + audit writes, returning 500 on failure. The open question was whether a 500 *after* Paystack had already created a transaction could cause a client retry to create a **duplicate provider transaction**.

Batch 3.1 closes both: M-A4 by aligning the routes with the DB state machine at the route boundary; M-A5 by adding an application-owned idempotency safeguard so a retry never re-calls Paystack for an attempt that already has a valid authorization URL.

No Critical findings. No authorization, RLS, tenant-boundary, or business-logic changes beyond the two targeted corrections. No API contract changes. No migrations.

## M-A4 — Align verification decision routes with the DB state machine

### Root cause (evidence)

The DB state machine is defined in `supabase/migrations/0103_verification_decision_history_and_state_machine.sql`, function `verification_cases_guard_status_transition()` (lines 79-107), a `BEFORE UPDATE OF status` trigger on `verification_cases`. The legal transitions are (lines 90-100):

```
not_submitted -> pending
pending       -> under_review
pending       -> expired
under_review  -> approved
under_review  -> rejected
under_review  -> resubmission_required
under_review  -> expired
rejected      -> pending
resubmission_required -> pending
```

`pending → rejected` and `pending → resubmission_required` are **NOT legal** — the trigger raises `Invalid verification_cases status transition`.

The `approve` route already required `under_review` (its guard: `if (caseData.status !== "under_review") return fail("conflict", ...)`). The `reject` and `request-correction` routes wrongly accepted `["pending", "under_review"]`. So:

1. Officer inserts a case as `pending` (or a freshly-submitted case is `pending`).
2. Officer calls reject/request-correction directly (without first calling start-review).
3. The route guard passed (`pending` was in the allow-list).
4. The `verification_decisions` insert succeeded.
5. The `verification_cases.update({status: "rejected"})` **failed the DB trigger**.
6. Pre-Batch-3: the error was swallowed → route returned 200 with `status: "rejected"` while the DB row stayed `pending` (the exact M-A4 defect: "decision recorded but case status stale").
7. Batch 3: the error was surfaced → route returned 500 (correct, but rejected a workflow the route guard had advertised as valid).

### Fix

Tighten the `reject` and `request-correction` route guards to require `under_review` (matching `approve`), with a stable `conflict` response for a `pending` case that instructs the officer to start review first. The guard runs **before** any decision-row insert, so no decision is recorded for an invalid transition (no partial state).

**Files changed:**
- `src/app/api/v1/admin/verification/cases/[id]/reject/route.ts` — guard now: `if (caseData.status !== "under_review") { if (status === "pending") return fail("conflict", "Case must be under review before it can be rejected. Start review first."); return fail("conflict", "Case status is '<status>'"); }`
- `src/app/api/v1/admin/verification/cases/[id]/request-correction/route.ts` — same pattern with correction-specific wording.

**What is preserved:** authorization checks (`verification.students.approve` / `verification.students.review`), the self-review restriction, the decision-insert 23505 conflict handling, the M-A4 Batch-3 error checks on the case-status + profile-status updates, and the GAP-F3 audit-RPC error check. No RPC or migration was created (§3 explicitly allows the route-level correction; creating an RPC "merely to avoid a small route-level correction" was forbidden).

**What is NOT changed:** the `approve` route (already required `under_review`), the `start-review` route (still moves `pending → under_review`), the DB state machine, the `verification_decisions` immutability trigger, RLS policies.

### Workflow now enforced

The canonical verification workflow is now consistent across all three decision routes:
`not_submitted → pending (submit) → under_review (start-review) → approved | rejected | resubmission_required (decide)`.

A `pending` case rejected/corrected directly returns `409 conflict` with `"Case must be under review before it can be rejected/correction can be requested. Start review first."` — and inserts **no** decision row.

## M-A5 — Verify safe behavior after Paystack initiation

### Root cause / analysis (evidence)

The payment POST flow (`src/app/api/v1/student/bookings/[id]/payment/route.ts`):

1. `create_payment_attempt` RPC (migration 0078, `create_payment_attempt`) — verifies ownership, booking state, hold not expired, no existing success; reads the immutable cost snapshot. **Idempotent:** if an existing attempt with `status in ('initialized','pending','processing')` exists, it returns the SAME `attempt_id` + `reference` (it does NOT create a new attempt or reference).
2. Paystack `initializeTransaction` (`src/lib/paystack/server.ts`) — creates a live provider transaction with the `reference` as the merchant idempotency key.
3. `payment_attempts.update` (stamp) — persists the `paystack_authorization_url` + sets `status='pending'`.
4. `audit_logs.insert` — records `payment.initialized`.

**The retry scenario (Batch 3's 500-after-init):**
- If step 3 (stamp) or 4 (audit) fails, Batch 3 returns 500. The attempt row is still `status='initialized'` with NO `paystack_authorization_url` (stamp failed) OR with the URL (audit failed). Paystack has a live transaction for that `reference`.
- On client retry, `create_payment_attempt` finds the existing `initialized`/`pending` attempt and returns the SAME `attempt_id` + `reference` (idempotent — no new attempt).
- The route then re-called `initializeTransaction` with the same `reference`. Paystack treats `reference` as unique per merchant, so re-init returns the original transaction (no duplicate). **But the route relied entirely on Paystack's idempotency guarantee**, and re-called Paystack even when the prior stamp had already succeeded (e.g., network drop after a successful stamp).

**Conclusion on the §4 question — "can a 500 after Paystack init cause a duplicate provider transaction on retry?":**
- With the existing `create_payment_attempt` idempotency (same attempt + same reference on retry) **and** Paystack's reference-uniqueness, a duplicate provider transaction does NOT occur in practice.
- However, the route did not verify this itself — it blindly re-called Paystack on every retry. This is the gap §4 required closing: "Do not initiate another provider transaction for an attempt that already has a valid provider reference."

### Fix (application-owned idempotency safeguard)

After `create_payment_attempt` returns the attempt, the route now performs a **scoped RLS read** of that attempt's `paystack_authorization_url` + `status` via the typed client (which carries the student's session; RLS policy `payment_attempts_select_own`: `student_id = self_profile_id()`). If the attempt already has a valid `paystack_authorization_url`, the route returns it directly **without calling Paystack** — preserving the exact response contract. If the read itself fails, the route returns `internal_error` (no silent fall-through to Paystack).

**File changed:** `src/app/api/v1/student/bookings/[id]/payment/route.ts` — added the scoped read + short-circuit between the RPC and the Paystack init.

**What this closes:**
- **Network-drop case** (prior stamp succeeded, client never got the response): retry returns the existing authorization URL without re-calling Paystack.
- **Stamp-failure case** (Batch 3's 500): retry reads `paystack_authorization_url = null`, falls through, re-initializes Paystack with the same reference (safe per Paystack idempotency), then re-stamps. No duplicate provider transaction.
- **Read-failure case**: 500, no Paystack call — no duplicate.

**What is preserved:** the `create_payment_attempt` RPC idempotency (unchanged), the post-init stamp + audit error checks (Batch 3, unchanged), the response contract (`authorization_url`, `reference`, `amount_kobo`, `currency`, `payment_attempt_id` — unchanged), the GET status handler (unchanged), RLS, the payment-attempt uniqueness rules. No `warning` field was invented (§4 forbade changing the contract without evidence). No idempotency/reconciliation schema change was needed (§4's stop condition not triggered).

### Payment retry/idempotency summary

| Scenario | create_payment_attempt | Scoped read | Paystack init | Stamp | Audit | Response |
|---|---|---|---|---|---|---|
| First call, all succeed | new attempt + ref | url=null | called (1×) | ok | ok | 200 + url |
| Retry after network drop (stamp had succeeded) | same attempt + ref | url=<existing> | **NOT called** | — | — | 200 + existing url |
| Retry after stamp failure (Batch 3 500) | same attempt + ref | url=null | called (same ref, idempotent) | ok | ok | 200 + url |
| Stamp fails | new attempt + ref | url=null | called (1×) | **fail → 500** | — | 500 (no leak) |
| Audit fails after stamp | new attempt + ref | url=null | called (1×) | ok | **fail → 500** | 500 (no leak) |
| Scoped read fails | new attempt + ref | **error → 500** | **NOT called** | — | — | 500 (no leak) |

## Files changed

| File | Change |
|---|---|
| `src/app/api/v1/admin/verification/cases/[id]/reject/route.ts` | Guard requires `under_review`; `pending` → 409 "start review first"; guard before decision insert |
| `src/app/api/v1/admin/verification/cases/[id]/request-correction/route.ts` | Same as reject, correction-specific wording |
| `src/app/api/v1/student/bookings/[id]/payment/route.ts` | Added scoped RLS read of existing attempt's `paystack_authorization_url`; short-circuit without re-calling Paystack; read-failure → 500 |
| `src/__tests__/api/api2_batch3_1_verification_payment.test.ts` | **New** — 16 focused tests for M-A4 + M-A5 |
| `scripts/tests/http-admin-api.test.ts` | Updated reject/correction cases to exercise pending→start-review→decide; added 409-on-pending + no-decision-row assertions |

## Regression tests

`src/__tests__/api/api2_batch3_1_verification_payment.test.ts` — **16 tests, all passing.**

**M-A4 (11 tests):**
- Pending case rejected → 409 conflict with "under review" + "start review" message.
- Pending case rejected → **no decision row inserted** (`mockSvc.from` not called).
- Start-review (under_review) → reject succeeds (200).
- DB transition failure (under_review → bogus, simulating a trigger rejection that slips past the guard) → 500, not success; no raw message leak.
- Already-decided case (approved) → 409.
- Pending case request-correction → 409 with instruction.
- Pending case request-correction → no decision row.
- Start-review → request-correction succeeds (200).
- Approve on under_review → 200 (regression guard).
- Approve on pending → 409 (approve already required under_review before Batch 3.1).

**M-A5 (5 tests):**
- Paystack init success + all writes succeed → 200 with the exact contract response; Paystack called exactly 1×.
- **Retry after an already-stamped attempt returns the existing URL WITHOUT calling Paystack** (no duplicate provider transaction) — asserts `paystackInit` not called + no service-role writes.
- Stamp failure after init → 500; Paystack called 1×; no leak.
- Audit failure after stamp → 500; no leak.
- Scoped read failure → 500; **Paystack NOT called** (no silent fall-through).
- Response contract keys are exactly `authorization_url, reference, amount_kobo, currency, payment_attempt_id` (unchanged).

**Admin live HTTP suite** (`scripts/tests/http-admin-api.test.ts`) — updated to exercise the valid workflow + boundary:
- `officer rejects PENDING case → 409 (must start review first)` ✓
- `reject on pending case inserted NO decision row` ✓ (DB-level assertion)
- `reject path: start-review → 200 (pending -> under_review)` ✓
- `officer rejects case (after start-review) → 200` ✓
- `request correction on PENDING case → 409 (must start review first)` ✓
- `request-correction on pending case inserted NO decision row` ✓
- `correction path: start-review → 200 (pending -> under_review)` ✓
- `request correction (after start-review) → 200` ✓

Tests assert **observable route behavior** (HTTP status, response body, response-contract keys) and **relevant provider/RPC calls** (`paystackInit` call count, `mockSvc.from` not called), not just mock implementation details.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 3.1 focused unit tests | 16 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | 352 passed, 33 skipped (`blocked.test.ts` stubs, by design) |
| Admin live HTTP suite | **26 passed, 0 failed** (was 18/2 at end of Batch 3; the 2 M-A4 failures are resolved, +8 new boundary tests) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |
| Payment-path review | retry/idempotency trace complete (table above); no duplicate provider transaction on any path |

### Pre-existing-failure check

The 2 admin HTTP failures at the end of Batch 3 (reject/correction on `pending` → 500) were **introduced by Batch 3** (verified 20/0 at pristine Batch 2 commit `eac0685` in the Batch 3 report). Batch 3.1 resolves them by aligning the routes with the DB state machine. No pre-existing failure is dismissed without evidence.

### Skipped live suites (exact reasons)

| Suite | Reason |
|---|---|
| `http-finance-api` (`run-finance-tests.sh`) | §5/§7 exclusion — payment/payout lifecycle side effects. M-A5's payment POST is covered by 5 mocked-Paystack unit tests (success, retry-no-duplicate, stamp-fail, audit-fail, read-fail, contract). |
| `http-payment-api`, `e2e-paystack-real`, other payment/payout/transfer/refund suites | §5 exclusion — real provider side effects. |

Skipped tests are never counted as passed.

## Acceptance decision

**Batch 3 can now be ACCEPTED.** Both acceptance risks are closed:

- **M-A4:** the reject/request-correction routes now align with the DB state machine (require `under_review`, matching approve). A `pending` case returns a stable 409 with a clear "start review first" instruction and inserts no decision row. The admin live HTTP suite is green (26/0). The latent state-machine bug is closed at the route boundary — no schema/RPC change needed.
- **M-A5:** the payment POST now has an application-owned idempotency safeguard. A retry for an attempt that already has a valid authorization URL returns it without re-calling Paystack — no duplicate provider transaction is possible on any path. The response contract is unchanged. No `warning` field was invented; no schema/reconciliation change was needed.

No in-scope finding remains unresolved. No deferred item lacks a documented justification.

## Remaining limitations / separately authorized work

- **`database.types.ts` regeneration** (API-1 deferred): `serviceClientUntyped()` (Batch 2/3) remains the interim bridge for `payment_attempts`, `audit_logs`, `support_tickets`, `refunds`, `referral_attribution_snapshots`. Regen + caller migration is a separate task. (The M-A5 safeguard uses the **typed** client for the scoped `payment_attempts` read, which is in `database.types.ts` — no untyped bypass for the new read.)
- **M-X3 / M-X4–M-X7 / L-class findings:** Batch 4+. Not in Batch 3.1 scope.
- **No PROD contact.** TEST project `mmepornkpjfuvsmbzrlg` only; PROD guard active.

## Remaining API-2 batches

| Batch | Scope | Status |
|---|---|---|
| 1 | H-leak cluster (error-message leaks) | DONE (`e8207748`) |
| 2 | H-inj + H-val (admin search injection + admin query validation) | DONE (`eac0685`) |
| 3 | M-swallow + M-audit (swallowed reads + unchecked audit/persistence RPCs) | DONE (`b143e41`) — **now accepted** (Batch 3.1 closes M-A4 + M-A5) |
| 3.1 | M-A4 + M-A5 acceptance-risk closure | **DONE (this task)** |
| 4 | M-X1–M-X6 + L-7 admin message leaks | Pending |
| 5 | L-6 wildcard selects (response-shape, needs compat check) | Pending |
| 6 | L-1–L-5, L-8, L-9 consistency | Pending |

**API-2 is NOT complete.** Batches 1, 2, 3 (+3.1) of 6 are published and accepted. Batches 4–6 remain. API-3 is not started.

---

*End of API-2 Batch 3.1 report. Batch 3 is now accepted: M-A4 and M-A5 are closed at the route/application layer with no schema or contract changes. API-2 as a whole is not declared complete; Batches 4–6 remain.*
