# API-2 Batch 3 — Implementation Report

**Programme:** NetLodge API — API-2 (validation, consistency, error handling)
**Batch:** 3 of 6 — Swallowed read errors + unchecked audit/persistence RPCs
**Date:** 2026-11-30
**Branch:** `feature/api-programme-1a-1b-1c`
**Parent commit:** `eac0685bd43bb17b16a79f77f2be3a2cd2a8b2ca` (API-2 Batch 2)
**Audit:** `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (M-swallow + M-audit clusters)

## Scope

Batch 3 remediates the two MEDIUM clusters from the API-2 audit that concern error handling on reads and persistence writes:

- **M-swallow (M-S1–M-S8)** — read operations that return success-shaped empty/default data (`ok([])`, `ok({zeros})`) after a database or dependency error, hiding the failure from the caller.
- **M-audit (M-A1–M-A5)** — audit or persistence RPC/insert calls whose returned errors are ignored or whose success is reported without verifying the required persistence outcome.

No Critical findings. No authorization, RLS, tenant-boundary, response-envelope, or business-logic changes. No API contract changes for valid requests. No migrations.

## Findings addressed (exact IDs, routes, before/after)

### M-swallow cluster

| ID | Route | Before | After |
|---|---|---|---|
| M-S1 | `GET /api/v1/student/notifications` | `if (error) return ok([], {total:0})` — failed read reported as empty inbox | `console.error` server-side + `fail("internal_error", "Lookup failed")`; zero-row success still returns empty array + `unread_count:0` |
| M-S2 | `GET /api/v1/support/tickets` | `if (error) return ok([], {total:0})` — failed queue reported as empty | `fail("internal_error", "Lookup failed")`; (M-X3 silently-dropped invalid filters left untouched — Batch 4) |
| M-S3 | `GET /api/v1/referrer/finance/overview` | `if (error) return ok({gross_allocated_kobo:0,...})` — failed balance RPC reported as **false zero balance** | `fail("internal_error", "Balance unavailable")` — a referrer never sees a false "no earnings" signal |
| M-S4 | `GET /api/v1/referrer/finance/ledger` + `payouts` | `error` discarded; `ok(data ?? [])` — failed read reported as empty list | destructure `error`; `fail("internal_error", "Lookup failed")` |
| M-S5 | `GET /api/v1/support/operations/workload` | `if (error) return ok([])` — failed aggregation reported as idle queue | `fail("internal_error", "Workload unavailable")`; also switched `serviceClient()` → `serviceClientUntyped()` |
| M-S6 | `GET /api/v1/admin/roles` + `permissions` + `config` | `if (error) return ok([])` on catalogue reads; `config` enrichment queries (active/pending versions) unchecked | catalogue error → `fail`; enrichment errors (permission-count, active-user-count, active/pending config versions) now checked and surfaced (partial data not silently presented) |
| M-S7 | `GET /api/v1/admin/verification/cases` + `admin/audit-logs` + `admin/finance/payouts` + `admin/finance/ledger` + `verification/cases` (public) | validation-failure returned `ok([], {total:0})` (200) instead of `fail("validation_failed")` (400); some also swallowed query errors | validation failure → `fail("validation_failed", ..., {details})` (400); query errors → `fail("internal_error")`. (`admin/users` M-S7 was already fixed in Batch 2.) |
| M-S8 | `GET /api/v1/agent/properties` + `assignments` + `properties/[id]/units` | validation-failure `ok([])`; main + sub-queries unchecked | validation failure → `fail("validation_failed")`; sub-query errors (assignments, properties, units) now checked and surfaced |

### M-audit cluster

| ID | Route | Before | After |
|---|---|---|---|
| M-A1 | `POST /api/v1/verification/cases` (student submit) | `log_audit_event` RPC result discarded; 201 returned regardless of audit write | check `auditErr`; on failure `fail("internal_error", "Case created but the audit event could not be recorded…")`. Case row is durable; non-idempotent insert NOT repeated (GAP-F3 principle). Actor/resource/event fields preserved. |
| M-A2 | `PATCH /api/v1/admin/users/[id]/status` | `user_status_history` insert + `log_audit_event` RPC errors discarded; 200 returned regardless | history insert checked BEFORE `profiles.update` — if it fails, status is NOT changed (no partial state: status+history are a consistency unit). Audit RPC checked after update — on failure `fail("internal_error", "Status updated but the audit event could not be recorded…")`. |
| M-A3 | `POST /api/v1/admin/finance/reconciliation/[id]/resolve` | `log_audit_event` RPC result discarded; 200 returned regardless | check `auditErr`; on failure `fail("internal_error", "Reconciliation updated but the audit event could not be recorded…")`. **Also fixed a latent arg-name bug:** the call passed `p_new_value` (NOT a `log_audit_event` parameter — the RPC uses `p_metadata`); PostgREST silently ignored it, so even a "successful" audit row had an empty metadata payload. Now uses `p_metadata`. Switched `svc as any` → `serviceClientUntyped()`. |
| M-A4 | `POST /api/v1/admin/verification/cases/[id]/{approve,reject,request-correction}` | `verification_cases.update` (case-status) + profile-table `update` (profile verification_status) errors discarded after the decision insert → "decision recorded but case status stale" | both updates now checked; on failure `fail("internal_error", "Decision recorded but the case status could not be updated; the case is in an inconsistent state and must be reconciled")` (or profile-status variant). Decision insert is non-idempotent (23505 on retry) → NOT repeated. (Audit RPC was already checked by GAP-F3 FINAL.) |
| M-A5 | `POST /api/v1/student/bookings/[id]/payment` | post-Paystack-init `payment_attempts.update` (auth-URL stamp) + `audit_logs.insert` + `record_payment_failure` RPC errors discarded | stamp + audit now checked; on stamp failure `fail("internal_error", "Payment initialized but the attempt could not be updated; please retry payment")`; on audit failure `fail("internal_error", "…audit event could not be recorded…")`. `record_payment_failure` RPC error logged server-side (Paystack init already failed; no live transaction to reconcile). Switched `serviceClient()` → `serviceClientUntyped()`. |

### Policy decisions (audit failure vs business-operation success)

Per §4, where a business mutation succeeds but a separate audit write fails, the existing project policy (GAP-F3 FINAL, established for verification approve/reject/request-correction) is: **fail loudly** with a stable `internal_error` so the missing audit trail is observable and can be reconciled; do NOT repeat the non-idempotent business mutation. Batch 3 applies this same policy consistently to M-A1, M-A2, M-A3, M-A5.

For M-A2 specifically, the `user_status_history` insert is treated as part of the status-change consistency unit (status + traceable history), so it is checked BEFORE the `profiles.update` — a history-insert failure prevents the status mutation entirely (no partial state). The audit RPC, which follows the durable status change, follows the GAP-F3 fail-loudly policy.

For M-A4, the case-status + profile-status updates are the business-state writes that bring the derived state into line with the recorded decision. A failure leaves the case in an inconsistent state (decision recorded, status stale) — the exact defect M-A4 describes — so it is surfaced loudly. The decision insert is non-idempotent and is NOT repeated.

For M-A5, the Paystack transaction is already live when the post-init writes occur; the `authorization_url` is already issued. The stamp (auth-URL persistence) and audit are required bookkeeping; a failure is surfaced loudly so the student retries payment init (which re-uses the existing pending attempt + reference) rather than proceeding with a half-stamped attempt that the GET status endpoint cannot read.

## Implementation summary

- **17 route handlers modified** across 16 files (M-S1–M-S8 + M-A1–M-A5).
- **1 shared helper changed:** `serviceClientUntyped()` in `src/lib/api/service-client.ts` re-typed as `createClient<any>` so `.from(table)` returns rows as `any` (not `never`) — this lets M-A3/M-A5/M-S5 routes read columns the live schema has without a type error, while keeping the "untyped" semantics the helper promises. The previous `createClient(...)` (no generic) inferred an empty `Database`, making `.from()` return `never` and breaking row-property access.
- **No new helpers, no new framework, no new dependencies.** All fixes use the existing `fail()`/`ok()`/`withErrorHandling` helpers and stable `ApiErrorCode` values (`internal_error`, `validation_failed`).
- **Server-side logging:** every surfaced error includes `console.error` with `code`, `message`, and the relevant resource/actor identifiers for operator correlation. No raw PostgREST/Postgres message is leaked to the client — all client-facing messages are static strings.
- **Authorization, RLS, tenant boundaries, filtering, sorting, pagination, response shape:** all preserved. No `requirePermission`/`requirePermissionAnyOf`/`requireActiveAssignment` gate removed or weakened.

## Compatibility impact

- **Valid requests:** unchanged behavior. A successful query with zero rows still returns the correct empty success response (verified by positive-control tests).
- **Error responses:** previously-swallowed DB/RPC errors now return `fail("internal_error", ...)` (500) with a static message + `correlationId`, instead of `ok([])`/`ok({zeros})` (200). This is a correctness improvement — silent false-success was the defect.
- **Validation failures (M-S7/M-S8):** now return `fail("validation_failed", ..., {details})` (400) instead of `ok([], {total:0})` (200). This corrects a contract drift (invalid input should be 400, not 200-with-empty).
- **M-A3 arg-name fix:** the `p_new_value` → `p_metadata` correction means audit rows now actually carry the resolution metadata (previously silently empty). No client-visible change.
- **M-A4 exposed a latent state-machine bug** (see "Deferred findings" below).

## Regression tests

`src/__tests__/api/api2_batch3_swallow_audit.test.ts` — **26 tests, all passing.**

Coverage by requirement (§6):
- **M-swallow failure path:** for each representative route (notifications, referrer overview, referrer ledger, admin/roles catalogue + enrichment, admin/audit-logs, agent/assignments), a DB/RPC error returns 500 `internal_error` (not 200 empty).
- **M-swallow success path (zero rows):** positive controls verify a successful query with zero rows still returns 200 with the correct empty success shape (prevents tests passing by rejecting all requests).
- **No internal message leak:** every error test asserts the response body does NOT contain the mocked internal DB message (`PGRST`, `schema leak`, `audit leak`, etc.).
- **Correlation ID + stable code:** error tests assert `body.error.code` and `body.error.correlationId` are present.
- **M-audit failure path:** for M-A1/M-A2/M-A3/M-A4/M-A5, a failed audit/persistence RPC/insert returns 500 (not 2xx success) with a message matching the "audit could not be recorded" / "could not be updated" pattern.
- **M-audit success path:** positive controls verify all-success returns the correct 200/201 response.
- **M-A2 no-partial-state:** test asserts that a failed `user_status_history` insert returns 500 BEFORE the `profiles.update` is reached (asserts the `from()` call count = 2, not 3).
- **M-A3 arg-name fix:** test asserts the audit RPC is called with `p_metadata` (NOT `p_new_value`) and that the metadata payload carries `note` + `mark_resolved`.
- **M-A4 state-sync:** tests for both case-status update failure and profile-status update failure, each returning 500.
- **M-A5 post-init:** tests for stamp failure and audit-insert failure, each returning 500.
- **Authorization preserved:** explicit test that `student/notifications` still calls `requirePermission("student.notifications.read_own")` before any query.

Tests assert the **actual returned API response** and the **mocked RPC arguments** (e.g. `mockSvc.rpc` called with `p_action`, `p_resource_id`, `p_actor_user_id`), not just that a helper was called.

## Quality-gate results

| Gate | Result |
|---|---|
| Batch 3 focused tests | 26 passed, 0 failed, 0 skipped |
| Full safe Vitest unit suite | 336 passed, 33 skipped (`blocked.test.ts` stubs, by design — not counted as passed) |
| `tsc --noEmit` (typecheck) | exit 0 |
| `eslint .` (lint) | exit 0 |
| `git diff --check` | clean |
| Secret scan (changed files) | clean — no literal secrets |
| DB-change review | **no migrations**, no RLS/role/grant/constraint/trigger changes |
| Admin live HTTP suite | 18 passed, **2 failed** — see below |

### Admin live HTTP — 2 failures (intended consequence of M-A4, NOT a regression)

The 2 failures are `officer rejects case → 200 got 500` and `request correction → 200 got 500`. **Established against the pristine Batch 2 commit:** with Batch 3 stashed, the admin suite passes 20/0; with Batch 3 applied, 18/2. So the failures are introduced by Batch 3 — specifically by the M-A4 fix.

**Root cause:** the DB state-machine trigger (migration 0103 `verification_cases_guard_status_transition`) only permits `under_review -> rejected | resubmission_required`. The admin test cases insert verification cases with `status: "pending"` and call reject/request-correction directly (without first calling start-review). The route's own guard allows `["pending", "under_review"]`, so it proceeds — but the DB trigger rejects the `pending -> rejected` transition, so the `verification_cases.update` fails.

In pristine Batch 2, this update error was **silently swallowed** (the route returned 200 with `status: "rejected"` even though the DB row remained `pending`) — the exact M-A4 defect: "decision recorded but case status stale." The Batch 3 M-A4 fix correctly surfaces this real failure as a 500. The test was passing in Batch 2 only because the swallow hid the DB error.

This is the **intended outcome** of fixing M-A4. The proper fix (require `under_review` in the reject/correction route guard to match approve, OR use an atomic `reject_verification_case()` RPC) is a route-logic/contract change beyond Batch 3's error-checking scope, and is **deferred per §4** (see "Deferred findings"). The Batch 3 fix is NOT reverted — reverting would re-hide the latent defect.

### Skipped live suites (exact reasons)

| Suite | Reason |
|---|---|
| `http-finance-api` (`run-finance-tests.sh`) | §5/§7 exclusion — payment/payout lifecycle side effects. M-A5 modified the payment POST, but its post-init writes are covered by the 3 Batch 3 unit tests (stamp failure, audit failure, positive control) with mocked Paystack. |
| `http-payment-api`, `e2e-paystack-real`, `http-phase9/91`, `http-landlord-images`, `http-unit-images`, `http-phase11`, `http-financial-integrity`, `http-finding-fee-logic` | Carried-forward §5 exclusions (real payments/payouts/notifications/Cloudinary; pre-existing fixture fragility). |

Skipped tests are never counted as passed.

## Deferred findings (out of Batch 3)

- **M-A4 latent state-machine bug (reject/request-correction on `pending` cases):** the routes accept `pending` cases but the DB trigger only permits `under_review -> rejected | resubmission_required`. The proper fix is either (a) tighten the route guard to require `under_review` (matching approve — a contract change), or (b) introduce/use an atomic `reject_verification_case()` RPC (a route-logic + possible RPC change). Both are beyond Batch 3's error-checking scope (§4: "do not implement… altered transaction boundary"). **Deferred for separate authorization.** The Batch 3 error-check fix remains in place — it correctly surfaces the defect rather than hiding it.
- **M-X3 (`support/tickets` silently-dropped invalid status/priority/category):** Batch 4 (admin message leaks + M-X cluster). Left untouched in Batch 3; only the error swallow was fixed.
- **M-X4/M-X5/M-X6/M-X7 (admin sub-query error checks, `.single()` on missing row, dashboard full-table scans):** Batch 4. Not in the M-swallow/M-audit clusters.
- **`database.types.ts` regeneration (API-1 deferred):** `serviceClientUntyped()` (now `createClient<any>`) is the interim bridge for `refunds`, `referral_attribution_snapshots`, `payment_attempts`, `audit_logs`, `support_tickets`. Regen + caller migration is a separate task.
- **`admin/finance/reconciliation` + `payment-exceptions` raw `"(select ...)"` constant subqueries (P4):** not injectable today (constants). Left as-is.
- **Landlord KYC gate vs landlord test fixture (pre-existing, F-class):** separate batch.

## Database / production confirmation

- **No migrations applied.** Batch 3 touches only application-layer route handlers + 1 shared helper + tests + docs.
- **No RLS / role / grant / constraint / trigger changes.**
- **No PROD contact.** TEST project `mmepornkpjfuvsmbzrlg` only; PROD guard active.
- **No credentials changed.** `.env.local` remains `0600`, git-ignored.

## Remaining API-2 batches

| Batch | Scope | Status |
|---|---|---|
| 1 | H-leak cluster (error-message leaks) | DONE (`e8207748`) |
| 2 | H-inj + H-val (admin search injection + admin query validation) | DONE (`eac0685`) |
| 3 | M-swallow + M-audit (swallowed reads + unchecked audit/persistence RPCs) | **DONE (this task)** |
| 4 | M-X1–M-X6 + L-7 admin message leaks | Pending |
| 5 | L-6 wildcard selects (response-shape, needs compat check) | Pending |
| 6 | L-1–L-5, L-8, L-9 consistency | Pending |

**API-2 is NOT complete.** Batch 3 of 6 is implemented, tested, and published. Batches 4–6 remain. API-3 is not started.

---

*End of API-2 Batch 3 report. Batch 3 is complete: its M-swallow and M-audit findings are remediated, regression-tested, documented, and committed + pushed. The M-A4 latent state-machine bug is exposed (not hidden) and deferred per §4. API-2 as a whole is not declared complete.*
