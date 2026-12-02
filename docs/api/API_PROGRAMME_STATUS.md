# NetLodge API Programme — Status Report

**Programme:** Close API-1A, Execute API-1B, Prepare API-1C
**Author:** Engineering (automated)
**Date:** 2026-11-29 (updated for Batch 3 publication and final acceptance remediation)
**Branch:** `feature/api-programme-1a-1b-1c` (active, HEAD at the final acceptance remediation commit). `main` at `4f0b87e` — unchanged throughout.
**Working tree:** Batches 1, 2 and 3 committed and pushed. A final acceptance audit (`API_FINAL_ACCEPTANCE_REPORT.md`) returned ACCEPTED WITH CONDITIONS; the two conditions within this programme's scope (P2-1 support-ticket dead code, D-1 stale publication text) were corrected in a remediation commit. Pre-existing mode-only drift remains unstaged.

---

## 1. Programme status at a glance

| Stage | Status | Deliverable |
|---|---|---|
| **Stage 0** — Close GAP-F3 Part 1 | ✅ **Complete and verified** | Closure in §2 below; `API_1B_GAP_F3_PART1_DIAGNOSTICS.md` preserved |
| **Stage 1** — API-1A acceptance | ✅ **Complete and verified** | `API_1A_ACCEPTANCE_REPORT.md` |
| **Stage 2** — API-1B handler pilot | ✅ **Complete and verified** | `API_1B_HANDLER_DESIGN.md`, `API_1B_PILOT_REPORT.md` |
| **Stage 3** — API-1C security assessment | ✅ **Assessment complete; Batches 1, 2 & 3 published; final acceptance audit complete (ACCEPTED WITH CONDITIONS), conditions remediated** | `API_1C_SECURITY_RISK_ASSESSMENT.md`, `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`, `API_1C_BATCH_2_IMPLEMENTATION_REPORT.md`, `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md`, `API_FINAL_ACCEPTANCE_REPORT.md` |

**Execution order honored:** Stage 0 → Stage 1 → Stage 2 → Stage 3 assessment → Batch 1 (published) → Batch 2 (published) → Batch 3 (published, `ba5c331`) → final acceptance audit → remediation commit (`fix(api): resolve final acceptance findings`).

---

## 2. Stage 0 — GAP-F3 Part 1 closure

| Item | Result |
|---|---|
| GAP-F3 Part 1 instrumentation (route.ts +27/−2, 9 booking-route tests) | ✅ Present and verified |
| Full unit suite | ✅ 188 passed / 33 skipped / 0 failed |
| TypeScript check | ✅ 0 errors |
| ESLint | ✅ 0 errors |
| Diagnostic report accuracy | ✅ `API_1B_GAP_F3_PART1_DIAGNOSTICS.md` matches implementation; correctly states root cause is unresolved |
| No raw DB error details to clients | ✅ Verified — only opaque `rpc_error_code` surfaced; message/details/hint server-side only |
| No credentials in tracked files | ✅ Verified — no live secret values in any tracked file (2 pre-existing pattern hits noted, neither is a live secret) |
| B0 reports + GAP-F3 report preserved | ✅ All 4 untouched |

**Closure status:**
- GAP-F3 Part 1 instrumentation: **complete (verified)**.
- GAP-F3 root cause: **unresolved** — requires a live reproduction (separately authorized) to capture the real `rpc_error_code`.
- Live reproduction against TEST: **not performed** (not authorized under the programme's global safety rules).
- Booking logic fix: **not authorized**.
- Migration changes: **not authorized**.

---

## 3. Stage 1 — API-1A acceptance

**Status: formally complete.** Full report: `API_1A_ACCEPTANCE_REPORT.md`.

| Criterion | Met? |
|---|---|
| Reliable unit/integration/e2e commands | ✅ |
| Reusable authenticated-user fixtures (student/landlord/agent/admin/etc.) | ✅ |
| Ownership + agent-assignment scenarios | ✅ |
| Verification-status + permission scenarios | ✅ |
| Safe DB test strategy (mocks, no shared-env risk) | ✅ |
| Provider mocks (Paystack HMAC ✓; email/SMS ⚠️ non-blocking gap) | ✅ (payments) / ⚠️ (notifications) |
| Critical regression coverage (auth, kobo, HMAC, rate-limit tiers) | ✅ |
| Clear unit/integration/e2e separation | ✅ |

**Test counts:** 188 unit tests pass (was 165 at API-1A merge; +9 GAP-F3 +14 API-1B pilot), 33 integration stubs intentionally skipped (live-env), 0 failures.

**Non-blocking gaps (documented for future):** 5 live-integration scenarios (cross-tenant concealment, ledger immutability, payment re-verify, booking atomicity, notification mocks) — all require an authorized live TEST env.

---

## 4. Stage 2 — API-1B handler pilot

**Status: complete and verified.** Full reports: `API_1B_HANDLER_DESIGN.md` (B1), `API_1B_PILOT_REPORT.md` (B2-B5).

### What was delivered

- **Shared `apiHandler`** (`src/lib/api/handler.ts`, 175 lines) — codifies the existing convention used by 180/191 routes. Thin orchestration over existing helpers; no re-implementation of auth/RLS/error-mapping.
- **3 pilot routes converted:** `GET /api/v1/me`, `GET /api/v1/landlord/properties`, `GET+POST /api/v1/landlord/properties/[propertyId]/units`.
- **14 regression tests** (`src/__tests__/app/api/v1/pilot-routes.test.ts`) covering the full per-route matrix (unauth/unauthz/auth/invalid-body/missing-resource/success/correlation-ID/no-leak).
- **Zero contract differences** pre- vs post-pilot (verified by the matrix in the pilot report §6).

### Verification

| Gate | Result |
|---|---|
| Pilot regression tests | 14 passed, 0 failed |
| Full unit suite | 188 passed, 33 skipped, 0 failed |
| Type check | 0 errors |
| Lint | 0 errors |

### Exit criterion (B5)

All 6 met: handler documented ✓, pilots use it ✓, contracts preserved ✓, authz preserved ✓, regression tests pass ✓, exceptions documented ✓. **Expansion to remaining routes NOT authorized** (awaits approval).

---

## 5. Stage 3 — API-1C security assessment, Batches 1, 2 & 3 implementation

**Status: assessment complete; Batches 1, 2 & 3 committed and pushed; final acceptance audit complete (ACCEPTED WITH CONDITIONS), in-scope conditions remediated.** Full reports: `API_1C_SECURITY_RISK_ASSESSMENT.md`, `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`, `API_1C_BATCH_2_IMPLEMENTATION_REPORT.md`, `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md`, `API_FINAL_ACCEPTANCE_REPORT.md`.

### Assessment findings

| Area | Finding |
|---|---|
| **C1 Route risk** | 191 routes classified: 38 CRITICAL (financial/admin), 29 HIGH (booking/ownership/KYC), ~60 MEDIUM, ~16 LOW, 10 SYSTEM (cron/internal) |
| **C2 Rate-limiting** | 98% v1 coverage (169/172); 3 trivial gaps; **8 public routes under-protected** (scraping surface); 91 routes use mutation fail-closed tier |
| **C3 Service-role** | 48 `serviceClient()` uses; ~9 legitimate (cron/webhook/internal), ~15 reviewable v1 uses (some type-drift-driven, e.g. `student/favourites`); proposed allowlist + CI lint |
| **C4 Authorization** | Strong PBAC-first (121 routes); no RLS-only financial routes; 3 P1/P2 verification targets (privilege-escalation on user-status, support queue scoping, deletion self-scoping); `requireRole` unused (good) |

### Implementation batches

- **Batch 1 (P0, low-risk):** ✅ **Implemented, tested, committed and pushed** (2026-11-28). Rate limits added to all 8 public routes via the existing `enforceRateLimit` read tier (60 req/min/IP, independent per-route buckets). Shared `client-ip.ts` helper introduced; `handler.ts` refactored to use it (pure refactor). 21 new regression tests; full suite 209 passed / 33 skipped / 0 failed; typecheck and lint clean. See `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`.
  - **Accepted deviation:** 60 req/min for `/public/pricing` and `/public/faqs` (assessment proposed 120/min). Approved by the operator as a deliberate simplification — no new limiter, `rate-limit.ts` unchanged. 120/min differentiation flagged as a Batch 3 tuning candidate.
  - **Auth/recovery sub-item:** verified — no app-layer auth/recovery API routes exist to tighten (Supabase Auth handles these client-side). Supabase project-level auth rate limits are outside this codebase.
- **Batch 2 (P1):** ✅ **Implemented, tested, committed and pushed** (2026-11-29, commit `2363e38`). Service-role access control: 12 reviewable routes swapped from `serviceClient` → `createTypedClient` (RLS suffices); 1 NEEDS_AUTHZ route (`landlord/.../occupants`) fixed with a `unitId`→`propertyId` ownership pre-check; 12 routes kept as REQUIRED_LEGITIMATE with documented reasons; 1 deferred (schema gap). Type-drift fixes in `database.types.ts` (`universities.slug`, `message_attachments`, `review_images`). CI allowlist test added. 17 new tests; full suite 226 passed / 33 skipped / 0 failed; typecheck and lint clean. See `API_1C_BATCH_2_IMPLEMENTATION_REPORT.md`.
  - **Assessment-claim correction:** the assessment's "favourites has a slug column" rationale was incorrect — the real type-drift was `universities.slug`, now fixed.
  - **Deferred:** `public/pricing` (needs anon-read RLS policy — DB migration out of scope), `student/account/deletion-request` (table+RPCs missing from migrations — schema gap), `student/avatar` (kept on service-role out of caution re: multipart-upload cookie timing).
- **Batch 3 (P2):** ✅ **Implemented, tested, committed and pushed** (2026-11-29, commit `ba5c331`). Authorization backstops + rate-limit hardening: (1) `admin/users/[id]/status` root_admin target privilege-escalation backstop (mirrors `assign_role`/`revoke_role` break-glass model, no new permission/rank system); (2) `support/tickets` list+detail — RLS already scopes correctly; no application-level backstop (an original "defense-in-depth" attempt was found unreachable dead code by the final acceptance audit and removed in the remediation commit); (3) `student/account/deletion-request` deferred as schema gap (full DB-change proposal in Batch 3 report §6); (4) new `expensive_read` rate-limit tier (10/min, fail-open) on 5 aggregate/dashboard routes; (5) new `public_read` tier (120/min, fail-open) on `/public/pricing` (FAQ reviewed separately, kept at 60/min). 20 tests post-remediation; full suite 246 passed / 33 skipped / 0 failed; typecheck and lint clean. See `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md`.

---

## 6. Branch, commit, working-tree status

| Item | Value |
|---|---|
| Branch (active) | `feature/api-programme-1a-1b-1c` |
| Local `feature/...1c` HEAD | API-1A/1B/1C-assessment at `a7ffcb0` + Batch 1 commit on top (this turn) |
| `origin/feature/...1c` | Matches local after Batch 1 push (this turn) |
| `main` (local + remote) | `4f0b87e46e3160cf091522e765dc5d666b6add00` — **unchanged throughout the programme** |
| Pre-Batch-1 baseline HEAD | `a7ffcb0b3119235831002ba524e8ed9fda1ba8ea` |
| Batch 1 content-modified files | 9 (8 public routes + `handler.ts` refactor) |
| Batch 1 new files | 2 (`client-ip.ts`, `src/__tests__/app/api/public/rate-limit.test.ts`) + 2 docs (this status update + `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`) |
| Mode-only dirty files | ~895 (pre-existing executable-bit drift, unrelated to this work — **not staged**) |
| `.env.local` | Present (TEST creds, gitignored — verified at `.gitignore:34`); never staged |

### Batch 1 changed/new files (this turn)

**Modified (tracked, content only):**
- `src/app/api/public/properties/route.ts` (+7/−0)
- `src/app/api/public/properties/[slug]/route.ts` (+6/−0)
- `src/app/api/public/properties/[slug]/units/route.ts` (+6/−0)
- `src/app/api/public/locations/route.ts` (+6/−0)
- `src/app/api/public/universities/route.ts` (+6/−0)
- `src/app/api/public/reviews/route.ts` (+6/−0)
- `src/app/api/public/pricing/route.ts` (+7/−1)
- `src/app/api/public/faqs/route.ts` (+6/−0)
- `src/lib/api/handler.ts` (+1/−14, pure refactor — `getClientIp` moved to shared module)

**New (untracked → committed):**
- `src/lib/api/client-ip.ts` — shared `getClientIp` helper
- `src/__tests__/app/api/public/rate-limit.test.ts` — 21 regression tests
- `docs/api/API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`
- `docs/api/API_PROGRAMME_STATUS.md` (this file, updated)

---

## 7. Test results (final, this programme)

| Suite | Result |
|---|---|
| `bun run test:unit` (full, post-Batch-3) | **244 passed, 33 skipped, 0 failed** (12 passed / 1 skipped files; +21 Batch 1 + 17 Batch 2 + 18 Batch 3 new tests) |
| `bun run typecheck` | **0 errors** |
| `bun run lint` | **0 errors** |
| `git diff --check` (Batch 3) | **clean** (no whitespace errors, no conflict markers) |
| Live integration suites (`scripts/tests/*`) | **Not run** — require live env + would create real bookings/payments (forbidden by programme safety rule §6) |

---

## 8. Remaining blockers and exact approvals needed

### Blocking — none for the completed stages

Stages 0, 1, 2 are complete and verified. Stage 3 assessment is complete. No blocker prevents review.

### Awaiting approval (explicit asks)

1. ~~**API-1C Batch 1** — implement rate-limiting on the 8 public routes + tighten auth/recovery routes.~~ **✅ Authorized, implemented, tested, committed and pushed (2026-11-28).** See `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md`.
2. ~~**API-1C Batch 2** — service-role allowlist enforcement + `database.types.ts` regeneration + CI lint.~~ **✅ Implemented, tested, committed and pushed (2026-11-29, commit `2363e38`).** See `API_1C_BATCH_2_IMPLEMENTATION_REPORT.md`.
3. ~~**API-1C Batch 3** — authorization backstop verification (privilege-escalation, queue scoping, deletion self-scoping) + expensive-read rate limits.~~ **✅ Implemented, tested, committed and pushed (2026-11-29, commit `ba5c331`).** See `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md`.
4. **API-1C Batch 3 deferred DB change — `account_deletion_requests` schema.** The `student/account/deletion-request` route is non-functional: the `account_deletion_requests` table and the `request_account_deletion`/`cancel_account_deletion` RPCs are missing from all migrations and `database.types.ts`. A complete DB-change proposal (table, self-scoped RLS, lifecycle, idempotency, admin access, audit, migration, tests) is in `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6. Requires separate authorization because it creates a migration + RLS policy.
5. **GAP-F3 root-cause reproduction** — a live `POST /api/v1/student/bookings` against TEST with the GAP-F3 Part 1 instrumentation in place, to capture the real `rpc_error_code`. Requires authorization because it creates a real booking.
6. **API-1B handler expansion** — rolling the `apiHandler` to the remaining ~177 eligible routes. Requires approval (directive B5).
7. ~~**Commit/push Batch 3** — the Batch 3 changes are in the working tree, verified, but not yet committed.~~ **✅ Committed (`ba5c331`) and pushed.** A subsequent remediation commit (`fix(api): resolve final acceptance findings`) corrected the P2-1 support-ticket dead-code finding and the D-1 stale publication text from the final acceptance audit.

### Not authorized (and correctly so)

- Booking logic fix (GAP-F3 Part 2) — pending root-cause identification.
- Migration changes / DB schema / RLS / functions / triggers.
- PROD access or changes.
- Real bookings or payments for testing.

---

## 9. Safety and change-control compliance

| Rule | Compliant? |
|---|---|
| No rebuild of app/DB | ✅ |
| No migrations created/applied | ✅ |
| No DB schema/RLS/function/trigger changes | ✅ |
| No PROD access/changes | ✅ |
| No destructive DB tests against shared envs | ✅ |
| No real bookings/payments | ✅ |
| No secrets/raw errors exposed | ✅ |
| No merging unrelated branches | ✅ |
| No push to `origin/main` | ✅ |
| No commits without authorization | ✅ |
| B0 + GAP-F3 reports preserved | ✅ |
| Changes scoped to active stage | ✅ |
| Stopped and reported when unsafe | ✅ (live reproduction; integration suites) |

---

## 10. Deliverables index

All programme deliverables (in `/home/z/my-project/netlodge/docs/api/`):

| Document | Stage | Status |
|---|---|---|
| `API_1A_ACCEPTANCE_REPORT.md` | 1 | Complete |
| `API_1B_HANDLER_DESIGN.md` | 2 (B1) | Complete |
| `API_1B_PILOT_REPORT.md` | 2 (B2-B5) | Complete |
| `API_1C_SECURITY_RISK_ASSESSMENT.md` | 3 (C1-C5) | Assessment complete |
| `API_1C_BATCH_1_IMPLEMENTATION_REPORT.md` | 3 (Batch 1) | Implemented, tested, committed and pushed |
| `API_1C_BATCH_2_IMPLEMENTATION_REPORT.md` | 3 (Batch 2) | Implemented, tested, committed and pushed (commit `2363e38`) |
| `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` | 3 (Batch 3) | Implemented, tested, committed and pushed (commit `ba5c331`); P2-1/D-1 remediated in follow-up commit |
| `API_FINAL_ACCEPTANCE_REPORT.md` | Final acceptance | ACCEPTED WITH CONDITIONS; in-scope conditions remediated |
| `API_PROGRAMME_STATUS.md` | Final | This document |
| `API_1B_B0_INTEGRATION_REPORT.md` | Prior (preserved) | Intact |
| `API_1B_B0_BOOKING_DIAGNOSTIC.md` | Prior (preserved) | Intact |
| `API_1B_B0_GAP_FIX_PROPOSALS.md` | Prior (preserved) | Intact |
| `API_1B_GAP_F3_PART1_DIAGNOSTICS.md` | Prior (preserved) | Intact |

---

## 11. Status legend

- ✅ **Complete and verified** — implemented, tested, gates green.
- 🟡 **Assessed but not implemented** — read-only assessment done; awaiting approval.
- 🔴 **Blocked** — cannot proceed without external input.
- ⏸️ **Awaiting approval** — ready to implement on authorization.

---

## 12. GAP-F3 FINAL closure (2026-11-30)

The GAP-F3 FINAL EXECUTION closed the KYC-to-booking workflow and resolved directly related API-1 blockers. Full detail in `docs/api/GAP_F3_FINAL_ACCEPTANCE.md`.

- **KYC fixture** (prior task `641e2e4`): one synthetic verified student (`api.booking.student@test.netlodge`, Auth `455d32ef-…3ba374fac4ff`, profile `8355cb78…`), `is_verified=true`. Identity discrepancy in the prior directive was reconciled: the committed doc was already correct; the wrong ID existed only in the directive.
- **Approval-audit defect (F1/F2):** root-caused to a `log_audit_event` overload ambiguity (PGRST203) silently swallowed by the approve/reject/request-correction routes. Fixed by migration `0114` (drop stale 6-arg overload) + route error-check. Independently verified: disposable approve now writes the `verification.approved` audit row; admin suite asserts it.
- **Booking audit regression (F3):** migrations 0094/0096/0098 accidentally dropped the `hold.created` audit INSERT from `create_booking`. Restored by migration `0115`. Booking suite `hold.created` assertion passes.
- **Booking POST response defect (F4):** `unit`/`cost` returned null due to PostgREST object-vs-array collapse. Fixed with shape normalization. Verified.
- **Stale integration tests (F5/F6/F7):** admin test updated to call `start-review` before `approve` + assert the audit row; booking test updated for seed-property selection + student KYC verification. Both suites now pass.
- **Real booking workflow (§5):** verified student created booking `4aec0af4` via the real HTTP API; `pending_payment`; cost breakdown 717750 NGN kobo (independently recomputed); no premature ledger/payment/payout; idempotency replay + conflict verified.
- **Live integration results:** verification 21/0, admin 20/0, booking 44/0, student 17/0; phase14 16/3 (notification-domain, non-blocking). 118 live HTTP assertions.
- **Non-blocking deferred (F8–F11):** `verification.review_started` enum; Phase14 notification counts; financial-integrity/finding-fee suites (property-selection fragility + §8 boundary); `database.types.ts` regen, account-deletion schema, API-1B expansion, fixture roles.

**API-1 decision: READY FOR API-2.** No unresolved critical/high API-1 blocker in the KYC-to-booking path. Production readiness is NOT declared.

---

## 13. API-2 — Validation, Consistency & Error Handling (in progress)

API-2 is a controlled improvement programme (no architecture rebuild, no business-logic changes, no DB migrations unless separately authorized). Audit: `docs/api/API_2_VALIDATION_CONSISTENCY_AUDIT.md` (192 routes surveyed; 0 Critical; High clusters: error-message leaks, PostgREST filter-injection, unvalidated admin query strings; Medium: swallow-into-success, unchecked audit RPCs; Low: pagination/uuid/koboAmount consistency). Six prioritized batches planned.

### Batch 1 — Error-message leak elimination (DONE, `e8207748`)

`docs/api/API_2_BATCH_1_REPORT.md`. Eliminated raw `error.message` interpolation from 10 client-facing `fail()` responses across 9 route files (landlord/agent profile + property submit/create, student bookings list/detail, student avatar, student profile FK, verification case submit). Pattern: static message to client + `console.error` server-side. No contract change (only `message` text; `code`/status stable). Tests: 12 new unit tests (all pass) + full unit suite 310/0 + live HTTP (student 17/0, verification 21/0, agent 21/0; landlord 10/10 pre-existing — KYC gate on landlord property creation, verified identical at pristine `15239b9`, not a Batch-1 regression). Typecheck/lint/diff/secret-scan clean. No migrations. PROD + main untouched.

### Batch 2 — Admin search injection + admin query validation (DONE, `eac0685`)

`docs/api/API_2_BATCH_2_REPORT.md`. Remediated the H-inj cluster (PostgREST filter-injection in admin `search` — `admin/users`, `admin/properties`) and the H-val cluster (unvalidated admin query strings — `admin/bookings`, `admin/finance/{refunds,commissions,transactions,payment-exceptions}`, `admin/system-health`). New shared helpers: `sanitizePostgrestIlike()` (escapes PostgREST filter-grammar + ILIKE wildcards) in `validation.ts`; `serviceClientUntyped()` (typed-client bypass for tables absent from `database.types.ts`) in `service-client.ts`. Enum allowlists derived from DB CHECK constraints. Removed all `as any` casts on status params. Fixed the structurally-broken `payment-exceptions` `count` aggregate (JS-side duplicate computation). Replaced fragile `.from("storage.buckets")` with Storage API `listBuckets()` in try/catch; replaced `environment: NODE_ENV` leak with `is_production: boolean`. Minor contract corrections documented: `admin/properties` `limit`→`per_page`; `admin/system-health` `environment`→`is_production`; validation failures now `400 validation_failed` (was `200 ok([])`). Tests: 30 new unit tests (all pass, incl. injection-vector assertions on actual `.or()`/`.ilike()` args) + full unit suite 310/0 + admin live HTTP 20/0. Typecheck/lint/diff/secret-scan clean. No migrations. PROD + main untouched. `http-finance-api` skipped (§5 — payment/payout side effects; documented, not counted as passed).

### Batch 3 — Swallowed read errors + unchecked audit/persistence RPCs (DONE, `b143e41`)

`docs/api/API_2_BATCH_3_REPORT.md`. Remediated the M-swallow cluster (M-S1–M-S8: DB/RPC errors mapped to `ok([])`/`ok({zeros})` across 17 read routes — student/notifications, support/tickets, referrer/finance/{overview,ledger,payouts}, support/operations/workload, admin/{roles,permissions,config,verification/cases,audit-logs,finance/payouts,finance/ledger}, verification/cases, agent/{properties,assignments,properties/[id]/units}) and the M-audit cluster (M-A1–M-A5: verification/cases POST, admin/users/[id]/status, admin/finance/reconciliation/[id]/resolve, admin/verification/cases/[id]/{approve,reject,request-correction}, student/bookings/[id]/payment). Pattern: distinguish empty success from query error — `fail("internal_error", static-message)` + server-side `console.error` with code/message/resource; preserve zero-row success shape. M-audit follows the GAP-F3 fail-loudly policy: a failed audit/persistence write after a durable business mutation is surfaced as `internal_error` (non-idempotent mutations are NOT repeated). M-A2 checks the `user_status_history` insert BEFORE `profiles.update` (no partial state). M-A3 also fixed a latent `p_new_value`→`p_metadata` arg-name bug in the `log_audit_event` call. `serviceClientUntyped()` re-typed as `createClient<any>` so `.from()` returns `any` rows (not `never`). Tests: 26 new unit tests (all pass — failure + success paths, no-leak, no-partial-state, arg-name, authz preservation) + full unit suite 336/0 + admin live HTTP 18/2. The 2 admin failures (reject/correction on `pending` cases → 500) were the **intended consequence** of M-A4: the fix surfaced a latent DB state-machine bug (routes accepted `pending` but the trigger only permits `under_review→rejected`), previously hidden by the swallow; verified 20/0 at pristine Batch 2 commit. The route-logic fix was deferred to Batch 3.1. Typecheck/lint/diff/secret-scan clean. No migrations. PROD + main untouched. `http-finance-api` skipped (§5; M-A5 covered by mocked-Paystack unit tests).

### Batch 3.1 — Close M-A4 and M-A5 acceptance risks (DONE, this task)

`docs/api/API_2_BATCH_3_1_REPORT.md`. Focused remediation of the two issues Batch 3 exposed. **M-A4:** the reject + request-correction routes accepted `pending` cases, but the DB state machine (migration 0103 `verification_cases_guard_status_transition`) only permits `under_review → rejected | resubmission_required`. Tightened both route guards to require `under_review` (matching approve), returning a stable `409 conflict` with a "start review first" instruction for `pending` cases BEFORE any decision-row insert (no partial state, no decision recorded for an invalid transition). No schema/RPC change (§3 allowed the route-level correction). **M-A5:** traced the full payment-init + retry path. `create_payment_attempt` (migration 0078) is idempotent (returns the same attempt + reference on retry), and Paystack treats `reference` as unique per merchant — so a 500-after-init does NOT cause a duplicate provider transaction on retry in practice. But the route blindly re-called Paystack on every retry, relying solely on Paystack's idempotency. Added an application-owned idempotency safeguard: a scoped RLS read (`payment_attempts_select_own`) of the existing attempt's `paystack_authorization_url` before Paystack init — if one already exists, return it directly WITHOUT calling Paystack (handles the network-drop case + the stamp-failure retry case; read-failure → 500, no Paystack call). Response contract unchanged; no `warning` field invented; no schema/reconciliation change. Tests: 16 new unit tests (all pass — pending-reject/correction 409 + no-decision-row; start-review→reject/correction success; approve still valid; paystack success/retry-no-duplicate/stamp-fail/audit-fail/read-fail/contract-unchanged) + full unit suite 352/0 + **admin live HTTP 26/0** (the 2 Batch-3 failures resolved, +8 boundary tests). Typecheck/lint/diff/secret-scan clean. No migrations. PROD + main untouched. **Batch 3 is now accepted** — both M-A4 and M-A5 are closed at the route/application layer.

### Batch 4 — Admin message leaks + miscellaneous validation risks (DONE, this task)

`docs/api/API_2_BATCH_4_REPORT.md`. Closed M-X1–M-X6 + L-7. **M-X1:** removed the dead `|| true` operand in `student/favourites` (guard collapses to `if (existing)`; inner branches already handle unit/null duplicates — no behavior change). **M-X2:** deduped the double `requireAccountActive()` call in `student/discover`. **M-X3:** `support/tickets` now validates `status`/`priority`/`category` with a `.strict()` Zod schema mirroring the DB CHECK constraints (migration 0054); invalid filters return `400 validation_failed` instead of being silently dropped → 200 unfiltered (intended contract correction; the pre-existing test asserting the old silent-drop contract was updated). **M-X4:** `admin/verification/cases/[id]` now checks `error` on all 3 sub-queries (case/documents/decisions); a DB error no longer silently returns `[]`. **M-X5:** `admin/users/[id]` `user_roles` query `error` now checked. **M-X6:** `admin/users/[id]/status` `.single()` → `.maybeSingle()` + explicit `error` check (DB error → 500, no longer masked as 404). **L-7:** 7 raw-RPC-message leak sites across 6 admin routes (`users/[id]/roles`, `finance/payouts/[id]/{approve,reject}`, `finance/refunds/[id]/{approve,reject}`, `risk/flags`, `risk/flags/[id]/notes`) now forward stable client-safe strings; `code` preserved. Tests: 29 new unit tests (all pass — no-leak with planted "SECRET" markers, correct codes, valid-workflow-200, contract preserved) + full unit suite 381/0 + admin live HTTP 26/0 (no regression). Typecheck/lint/diff/secret-scan clean. No migrations, no RLS/role/grant changes, no PROD contact. **Batch 4 accepted.**

### Batch 5 — Wildcard SELECT compatibility review (DONE, this task)

`docs/api/API_2_BATCH_5_REPORT.md`. Closed L-6 for the three assigned admin/finance routes. **`admin/finance/ledger`:** `select("*")` → explicit 12-col list (of 17), preserving every field the `LedgerEntry` frontend interface renders, dropping 5 unused internal columns (`actor_user_id`, `effective_at`, `idempotency_key`, `payment_attempt_id`, `reversal_of_id`). **`admin/finance/payouts`:** `select("*")` → explicit 11-col list (of 16), preserving every field the `Payout` frontend interface renders, dropping 4 unused internal columns; `bank_account_ref` (rendered) preserved. **`admin/finance/transactions/[id]`:** `payment_attempts` `select("*")` → explicit list excluding the 3 Paystack provider-secret fields (`paystack_access_code`, `paystack_authorization_url`, `provider_response`) — provider credentials/PII that should never reach any client, even admin; the 2 `financial_ledger_entries` sub-queries aligned to the same 12-col list as the ledger route; `bookings`/`booking_cost_breakdowns`/`booking_financial_allocations` wildcards **retained** with a documented dependency (no frontend consumer of the body, no secrets on those tables, enumeration fragility cost). Envelope, `meta.pagination`, ordering, nesting, nullability, authz, and RLS unchanged on all three routes. Tests: 15 new unit tests (explicit select-string asserted via captured `.select()` cols, all consumed fields present, dropped cols absent, planted `SECRET_*` markers never in response, DB-error → 500, authz 403, invalid input → 400) + full unit suite 396/0 + admin live HTTP 26/0 (no regression). Typecheck/lint/diff/secret-scan clean. No migrations, no PROD contact. **Batch 5 accepted.**

### Batch 5.1 — Verify retained nested wildcards (DONE, this task)

`docs/api/API_2_BATCH_5_1_REPORT.md`. Focused column-by-column review of the three nested wildcards Batch 5 provisionally retained in `admin/finance/transactions/[id]`. "No frontend consumer of the body" re-verified across the whole repo (only a dead `<Link>` to a non-existent `[id]` page; zero `fetch()` calls; only the Batch 5 regression test imports the route). All three nested wildcards **narrowed to explicit allowlists** after the review found inappropriate exposure: `bookings` `*` → 7-col list (of 15; dropped `student_id` student-PII, `notes` internal notes, `cancelled_by` internal actor id, `cancellation_reason`, `hold_expires_at`, `property_id`, `updated_at`); `booking_financial_allocations` `*` → 13-col list (of 14; dropped `allocation_snapshot` redundant jsonb snapshot); `booking_cost_breakdowns` `*` → 14-col list (of 15; dropped `fee_rule_version` internal config versioning). No bare `*` remains in the route. Response nesting/envelope/nullability/ordering/authz/RLS unchanged. Tests: 6 new select-string unit tests (a `nestedSelect()` helper extracts each parenthesized sub-selection so disallowed-column assertions are scoped to the correct nested table, not the whole select string; asserts no bare `bookings(*)`, allowlist completeness, and no-leak via select) — 21 total in the file; full unit suite 402/0; admin live HTTP 26/0 (no regression). Typecheck/lint/diff/secret-scan clean. No migrations, no PROD contact. **Batch 5.1 accepted.** The Batch 5 "retained wildcards" carryover is closed. *(Column-count correction recorded in Batch 6: `booking_financial_allocations` is 14 total / 13 selected — the Batch 5.1 report's "13 total" was a miscount; both migration `0036` and `database.types.ts` confirm 14.)*

### Batch 6 — Final validation and dashboard query consistency (DONE, this task)

`docs/api/API_2_BATCH_6_REPORT.md`. Final planned implementation batch of API-2. Resolved all eight documented findings (L-1–L-5, L-8, L-9, M-X7) and closed both tracked silent-swallow carryovers. **L-1:** new `paginationQuerySchema` (plain ZodObject, accepts legacy `per_page` alias + canonical `perPage`, max 100, >100 → 400) in `validation.ts`; 10 of 11 listed routes converted (`support/tickets` left inline, already max-100), `?per_page=` contract preserved. **L-2:** `student/notifications` standardized on `page`+`perPage` (`?limit=` kept as deprecated alias). **L-3:** `student/discover` reuses shared `propertyTypeSchema` (+ `koboAmount` for rent bounds). **L-4:** `receipt`→`requirePermission("student.bookings.read_own")`, `retry`→`requirePermission("student.bookings.create")` (strict strengthening — each wraps the prior weaker call). **L-5:** `referrer/profile` `requireAuth`→`requireAccountActive` (strict strengthening). **L-8:** landlord unit routes reuse `koboAmount` (same semantics; no money calc change). **L-9:** 3 landlord routes validate `propertyId`/`unitId` with `uuidSchema` → `400 invalid_uuid` (was 500). **M-X7:** `admin/operations/overview` two unbounded `select("status")` row-scans → per-known-status `head:true` counts (0 rows fetched; `{status:count}` semantics preserved); all 3 dashboard routes now check `error` on every count group → `500 internal_error` (was misleading zero totals). **Carryover A:** `admin/risk/flags` GET swallow → `fail("internal_error")`. **Carryover B:** `admin/finance/transactions` LIST swallow → `fail("internal_error")`. No migrations/RPCs/indexes/schema changes; no PROD contact; no auth weakening (L-4/L-5 strictly strengthen). Tests: 24 new focused unit tests (pagination valid/invalid/alias/over-100, UUID malformed→400 before DB, kobo boundary zero/negative/fractional, auth denial→403, dashboard bounded-query `head:true` assertion + per-status totals + empty + DB-error→500, carryover regression) — full unit suite **426/0** (33 skipped by design); admin live HTTP 26/0 (no regression). Typecheck/lint/diff/secret-scan clean. `core.fileMode=false` (Batch 5.1) — file-mode integrity verified independently via `git ls-tree HEAD` + `os.lstat` (829 mode-only drift, no content divergence). **Batch 6 accepted. API-2 COMPLETE.**

### Remaining API-2 batches

| Batch | Scope | Status |
|---|---|---|
| 6 | L-1–L-5, L-8, L-9 + M-X7 consistency (pagination helper, uuid path validation, koboAmount reuse, auth-gate alignment, dashboard scans) | ✅ **DONE (Batch 6)** |
| FC-1 (follow-up) | Final consistency remediation — 8 remaining unchecked / silent-swallow query paths (finance/transactions search branch ×2 + 6 admin list routes: review-reports, reviews/queue, properties, finance/refunds, finance/commissions, bookings) surfaced by the final acceptance audit | ✅ **DONE (final consistency remediation)** — DB error → 500 `internal_error` (was 200-empty); 22 new focused unit tests; full suite/admin HTTP/typecheck/lint/diff/secret-scan clean |
| FC-2 (follow-up) | Final silent-error pass — 13 additional `if (error) return ok(...)` silent-swallow query paths in student/landlord/agent routes (student/refunds, student/reviews/eligible, student/conversations/[id]/messages, student/conversations, student/support/tickets, landlord/agents, landlord/reviews, landlord/finance/overview, landlord/finance/ledger, landlord/support/tickets, agent/payouts, agent/support/tickets, agent/commissions) surfaced by the FC-1 wider scan | ✅ **DONE (final silent-error pass)** — DB error → 500 `internal_error` (was 200-empty/zero); 13/13 confirmed & fixed, 0 false positives; 39 new focused unit tests; full suite/typecheck/lint/diff/secret-scan clean. FC-3 (unchecked sibling destructures) + FC-4 (ledger validation-as-success) registered as new findings, not fixed (out of scope). |
| FC-3 (follow-up) | Unchecked supporting-query errors — 6 sites / 4 routes (data-only destructures, no `error` check): `student/conversations` (read-state + last-message + unread-count), `student/reviews/eligible` (`reviews` lookup), `landlord/agents` (`property_ownerships` ownership lookup), `landlord/reviews` (`property_ownerships` ownership filter). Failure → partial/misleading 200. Surfaced during FC-2 inspection. | ✅ **DONE (FC-3/FC-4 remediation)** — supporting-query DB error → 500 `internal_error` (was partial 200); 0 false positives; 28 new focused unit tests (FC-3 + FC-4 combined); full suite/typecheck/lint/diff/secret-scan clean; safe student/landlord/agent HTTP integration suites re-verified. |
| FC-4 (follow-up) | Validation-as-success — `landlord/finance/ledger` L16 returned `ok([], {total:0})` 200 on query-param validation failure instead of `400 validation_failed`. Surfaced during FC-2 inspection. | ✅ **DONE (FC-3/FC-4 remediation)** — invalid input → 400 `validation_failed` with details (was 200 empty); valid input → 200 unchanged; ledger rules/money units/DB behavior unchanged; covered in the same 28-test file. |

Also deferred: `database.types.ts` regeneration (API-1 deferred; `serviceClientUntyped()` is the Batch 2/3 interim bridge — the M-A5 safeguard uses the typed client for the `payment_attempts` read, which is in `database.types.ts`); `admin/finance/reconciliation` raw constant subqueries (P4, not injectable); landlord-test KYC-gate fixture staleness (pre-existing). The two previously-flagged out-of-scope silent-swallows (`admin/risk/flags` GET line 40, `admin/finance/transactions` LIST line 73) were **closed in Batch 6**. The previously-open `admin/finance/transactions` LIST **search branch** (2 unchecked-query sites) plus six additional admin list-route silent-swallows (`admin/review-reports`, `admin/reviews/queue`, `admin/properties`, `admin/finance/refunds`, `admin/finance/commissions`, `admin/bookings`) — 8 paths total, registered as FC-1 — were **closed in the final consistency remediation** (DB error → 500 `internal_error`, stable message, server-side log; legitimate empty → 200 unchanged). A subsequent wider scan surfaced 13 more `if (error) return ok(...)` silent-swallows in student/landlord/agent routes (registered as FC-2) — **closed in the final silent-error pass**. Two adjacent defect classes discovered during that pass — **FC-3** (unchecked data-only destructures in sibling queries — `student/conversations` read-state/last-message/all-messages, `student/reviews/eligible` reviews lookup, `landlord/agents` ownerships lookup, `landlord/reviews` ownerships filter) and **FC-4** (`landlord/finance/ledger` L16 validation-as-success — returned 200 empty on bad query params instead of 400) — were **closed in the FC-3/FC-4 remediation** (FC-3: DB error → 500 `internal_error`, stable message, server-side log; FC-4: invalid input → 400 `validation_failed` with details; legitimate empty/valid input → 200 unchanged). See `API_FINAL_SILENT_ERROR_REMEDIATION_REPORT.md` and `API_FC3_FC4_REMEDIATION_REPORT.md`.

**API-2 is COMPLETE.** Batches 1, 2, 3 (+3.1), 4, 5, 5.1, 6 are all published and accepted, and the FC-1, FC-2, FC-3, and FC-4 follow-up remediations are all resolved. L-1–L-9 and M-X7 are all resolved; both tracked silent-swallow carryovers and the 8 (FC-1) + 13 (FC-2) + 6 (FC-3) + 1 (FC-4) follow-up paths are closed. **API-3 Batch 1 is COMPLETE** (see §14); Batches 2–5 are not started. **API-2 completion / API-3 Batch 1 are NOT equivalent to go-live approval — production readiness is NOT declared.**

---

## 14. API-3 Batch 1 — Structured logging foundation (DONE, 2026-12-01)

`docs/api/API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md`. Implemented the approved
structured-logging direction (roadmap GAP-4; Architecture Proposal decision #3
"Approve structured logging via pino"). Scope was **Batch 1 only**: a shared
logger, integration into the existing `withErrorHandling`/`apiHandler`
wrappers, a small 4-route pilot, tests, and documentation. No middleware, no
route-authorization remediation, no migrations, no RLS/role changes, no
financial-behavior changes, no infrastructure changes, no response-contract
changes.

**Recovery (Option A):** before Batch 1, the mandatory preflight found local
state had drifted (HEAD behind remote, `core.fileMode=true`, `.env.local`
`0755`, 881 mode-only working-tree changes). The operator authorized a
non-destructive recovery: `core.fileMode=false` (local), `chmod 0600 .env.local`,
`git merge --ff-only 603493e`. No reset/rebase/force-push/clean. All 881
"changes" were mode-only (hash-verified, zero content). Preflight re-passed:
HEAD `603493e` == remote, working tree clean, `.env.local` `0600` + gitignored,
`main`/`origin/main` unchanged at `4f0b87e`.

**Logger architecture:** Pino 9.14.0 + pino-pretty 11.3.0 (both MIT, 0 npm-audit
advisories). `src/lib/api/logger.ts` — typed `Logger` interface, server-only
(`import "server-only"`), JSON-to-stdout in prod / pretty in dev / silent in
test. Two-layer redaction: (A) pino `redact.paths` (top-level + nested
authorization/cookie/password/token/service-role/Paystack/KYC/card/signed-URL,
depths 0–3, `censor: "***"`); (B) custom `serializeErr` (Error →
`error_name` + opaque `code` (SQLSTATE only) + `status` + capped
`stack_summary`; raw `message`/`details`/`hint` stripped). One correlation ID
per request — camelCase `correlationId` (matching `apiHandler`/`fail()`) shared
between log + client response; the snake_case `getRequestContext.correlation_id`
(audit DB) is unchanged (no third format).

**Shared-wrapper integration:** `withErrorHandling` now logs the unexpected
`internal_error` branch **once** with a correlationId shared with the client
response; expected AuthError (401/403/404/400) + ZodError (validation) are
**not** logged (no noise). `apiHandler` threads its per-request correlationId
into `withErrorHandling` + emits a debug-level request-end trace (suppressed
in prod). **No contract change** — `{ data }`/`{ data, meta }`, error envelope,
codes, HTTP statuses, auth, authz, rate limits, validation all identical.

**Pilot routes (4):** `GET /api/v1/me` (apiHandler + authenticated), `GET /api/v1/admin/overview` (admin + legacy wrapper; 2 `console.error` → `logger.error`), `GET /api/public/properties` (public + legacy wrapper), `GET /api/v1/student/notifications` (authenticated + legacy wrapper; 1 `console.error` → `logger.error`). The pilot demonstrates: successful requests not excessively logged; expected validation/authz errors not logged as server failures; unexpected exceptions logged once (not duplicated); correlation IDs link request + error log; sensitive values redacted.

**Tests:** 30 logger tests (12 required scenarios — JSON output, levels,
correlation propagation, safe error serialization, nested redaction,
auth-header/cookie redaction, password/token/service-role redaction, KYC +
payment redaction, no duplicate logging, withErrorHandling/apiHandler compat,
contracts unchanged, no browser-bundle leak) + 8 pilot route regression tests.
All secrets in tests are synthetic (`synthetic-sk_live_xxx`, `sk_live_SYNTHETICKEY`,
`sk_live_value`). Full safe Vitest suite **553 passed / 33 skipped / 0 failed**
(was 515; +38 new).

**Verification:** typecheck 0 errors; ESLint 0 errors; `git diff --check`
clean; secret scan clean (synthetic markers only); npm audit — pino/pino-pretty
0 advisories (1 pre-existing moderate in `next` 16.0.0–16.4.4, unrelated, out
of scope); production build succeeded; **bundle inspection — 0 pino/logger
symbols in any client chunk**, logger correctly bundled server-side, pino-pretty
tree-shaken from prod standalone, no `server-only` throw in client chunks.

**Files:** new `src/lib/api/logger.ts`, `src/__tests__/lib/api/logger.test.ts`,
`src/__tests__/api/api3_batch1_logging_pilot_routes.test.ts`,
`docs/api/API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md` (this section's source);
modified `package.json`, `bun.lock`, `src/lib/api/response.ts`,
`src/lib/api/handler.ts`, `src/app/api/v1/admin/overview/route.ts`,
`src/app/api/public/properties/route.ts`, `src/app/api/v1/student/notifications/route.ts`,
`docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md`, `docs/api/API_PROGRAMME_STATUS.md`.

**Known limitations (not blocking):** only 4 pilot routes instrumented (~187
remain on bare `console.error`); cron + webhook routes are a pre-existing
logging blind spot (highest-value next adoption target); two correlation-ID
systems remain unified only on the logging/response side; no edge-runtime
logger (no edge routes exist today); `error-sanitize.ts` intentionally not
wired into server logs (server keeps diagnostic detail; clients get the stable
generic message via the existing `fail()` envelope).

**Authorization state:** Decision #3 (pino) granted for Batch 1. Gate 2
passage confirmed. Decision #4 (middleware) outstanding for Batch 2.
**Stopping after Batch 1 for Chief Engineer review.** Not proceeding to
middleware or broad route adoption. No merge to `main`, no deploy, no PROD
access, no schema/RLS/role/credential changes.

---

## 15. API-3 Batch 2 — Next.js middleware (proxy) defense-in-depth (DONE, 2026-12-01)

`docs/api/API_3_BATCH_2_MIDDLEWARE_REPORT.md`. Implemented the approved
middleware/proxy defense-in-depth direction (roadmap GAP-5; Architecture
Proposal decision #4). Scope was **Batch 2 only**: inspect Next.js 16
requirements, design a route-classification + matcher, extend the existing
proxy to add the missing `/api/v1/*` defense-in-depth 401, add the first-ever
proxy tests, and document. No business-operation authorization, no
server-side permission-check replacement, no public-request blocking, no
webhook/cron bypass, no weakened route authorization, no client-supplied-role
trust, no session-token exposure, no redirect loops.

**Critical Next.js 16 finding:** `middleware.ts` is **deprecated and renamed
to `proxy.ts`** in Next.js 16 (v16.0.0). The project already had a pre-existing
`src/proxy.ts` (commit `dbaa9fa`) implementing Supabase session refresh +
protected-page redirect + CSP nonce + F-03 open-redirect validation — but it
**short-circuited ALL `/api/` routes** with no auth check, so the roadmap's
GAP-5 requirement ("401 for unauthenticated `/api/v1/` requests") was not met.
Batch 2 is therefore a **surgical extension**, not a from-scratch implementation.

**Implementation:** added `proxyApiV1(request)` helper — refreshes the Supabase
session via `createServerClient` (standard `@supabase/ssr` pattern), returns a
stable 401 `unauthenticated` envelope (`{ error: { code, message, correlationId } }`,
matching `src/lib/api/response.ts` `fail("unauthenticated")`) if no session,
else passes through with refreshed cookies. No CSP/nonce (JSON responses don't
need it); no page redirect (API clients expect 401, not 302). Fails OPEN if
Supabase is unreachable (returns 401, not 500). The main `proxy` function now
delegates `/api/v1/*` to `proxyApiV1` instead of short-circuiting all `/api/`.
Matcher refined to exclude `api/public|api/webhooks|api/cron|api/internal`
(own auth, never blocked) while keeping `/api/v1` matched. Existing
session-refresh + protected-page redirect + CSP nonce + F-03 validation
**unchanged**. Node.js runtime (default in Next 16; correct for Supabase SSR;
the `runtime` config option throws if set in proxy files).

**What the proxy does NOT do (by design):** does NOT check permissions, roles,
or account-status (those need DB RPCs — `has_permission`, `is_account_active`,
`self_profile_id` — too expensive per-request + would duplicate the
authoritative boundary); does NOT trust client-supplied roles/user-ids
(spoofed `x-user-id`/`x-role` headers ignored; identity from validated session
only); does NOT authorize business operations; does NOT block public/webhook/
cron/internal routes; does NOT expose session tokens (401 body has only
code/message/correlationId — verified by test).

**Tests:** 40 new proxy tests (first-ever coverage) across 14 groups:
unauthenticated requests, authenticated active accounts, suspended/inactive
(proxy passes — account-status is per-route), public routes, administrative
routes, authentication callbacks, webhook+cron exclusions, internal worker
routes, static asset exclusions, redirect-loop prevention, server-side authz
remains authoritative, F-03 open-redirect validation preserved, Supabase-
unreachable fail-open/closed, no sensitive-info exposure. All session values
synthetic. Full safe Vitest suite **593 passed / 33 skipped / 0 failed** (was
553 after Batch 1; +40 proxy tests).

**Verification:** typecheck 0 errors; ESLint 0 errors; `git diff --check`
clean; secret scan clean (synthetic markers only); production build succeeded
(build output shows `ƒ Proxy (Middleware)`); **bundle inspection — 0 proxy
symbols in any client chunk**, proxy correctly bundled server-side;
**manifest inspection — `/_middleware` registered with `runtime: "nodejs"` +
the exact matcher** (including `api/public|api/webhooks|api/cron|api/internal`
exclusions, `/api/v1` included) in `functions-config-manifest.json`.

**Files:** new `src/__tests__/lib/proxy.test.ts`, `docs/api/API_3_BATCH_2_MIDDLEWARE_REPORT.md`;
modified `src/proxy.ts` (+112/-7), `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md`,
`docs/api/API_PROGRAMME_STATUS.md`.

**Known limitations (not blocking):** proxy checks only session presence (not
account-status/permissions — by design); no live end-to-end proxy validation
(unit tests + build/manifest only; live requires deploy, out of scope); proxy
401 uses a fresh correlationId (runs before `apiHandler`); CSP not applied to
`/api/v1` JSON responses (correct — CSP is for HTML); `(app)` layout remains a
client component (proxy closes unauth-navigation gap; wrong-role-page still
renders shell before client redirect — server-side `requirePermission` + RLS
is the real boundary).

**Authorization state:** Decision #4 (middleware) granted for Batch 2.
**Stopping after Batch 2 for Chief Engineer review.** Not proceeding to
GAP-1/GAP-2 route-authorization remediation. No merge to `main`, no deploy,
no PROD access, no schema/RLS/role/credential changes.

---

## 16. API-3 Batch 3 — Authorization inventory and remediation plan (INVENTORY DONE, 2026-12-01)

`docs/api/API_3_BATCH_3_AUTHORIZATION_INVENTORY.md`. Chief Engineer accepted
Batch 2 with conditions and authorized **Batch 3 inventory and planning only**.
The directive mandated re-inventorying the roadmap's GAP-1 (38 RLS-only) and
GAP-2 (6 `requireAuth`-only) routes against current source, recording 9
attributes per route, distinguishing authentication from authorization, and
**not implementing remediation**.

**Headline finding — the roadmap's Batch 3 premise is not supported by current source.** A read-only inventory of all 192 `route.ts` files (via a local-only extractor script + two parallel read-only subagents that read every GAP-1/GAP-2 route file and the relevant SECURITY DEFINER RPC migrations) found:

1. **GAP-1 = 38 (unchanged), but 0 genuine authorization gaps.** Every one of the 38 `requireAccountActive`-only routes has a **legitimate** authorization story — RLS self-scope (`user_id = auth.uid()`), a SECURITY DEFINER RPC that raises `'Not authorized'`/`'Not your case'` (e.g. `add_ticket_message`, `change_ticket_status`, `submit_verification_case`, `resubmit_verification_case`), or an explicit in-app ownership check (e.g. `landlord/documents` checks `caseRow.entity_user_id !== profileId` → 401; `verification/cases/[id]/documents/[documentId]` DELETE checks `doc.uploaded_by !== profileId` → 404). Adding `requirePermission` to these "manage my own data" routes would be misapplied — no permission code applies, and the routes already call `requireAccountActive`.

2. **GAP-2 = 2, not 6** (API-1C/API-2 remediated 4). Both remaining `requireAuth`-only routes are **intentional**: `/api/v1/me/permissions` was deliberately relaxed from `requireAccountActive` to `requireAuth` in a Phase 1 fix (so pending-verification users can load the dashboard shell — returns only own roles + permission codes); `/api/v1/student/overview` reads own-row dashboard aggregates via RLS. The 6th historical member, `/api/v1/student/account/deletion-request`, is `requireAuth`-only + uses `serviceClient()` (bypasses RLS) — but it is a **non-functional route**: the `account_deletion_requests` table and the `request_account_deletion`/`cancel_account_deletion` RPCs are **absent from all migrations and `database.types.ts`** (confirmed by repo-wide grep). This is a **known, tracked, confirmed schema gap** (`API_FINAL_ACCEPTANCE_REPORT.md` §9.1; scope plan §64; `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 has the complete DB-change proposal), awaiting separate migration authorization — **not a new urgent defect**.

3. **0 ambiguous routes** requiring Chief Engineer decision.

**Classification:** 41/42 routes adequately protected (Patterns A–E + GAP-2 intentional); 1 non-functional (deletion-request, known). **Genuine authz gaps: 0.**

**7 non-authorization findings** surfaced (each needs its own authorization; none are security gaps; none in scope for API-3): (1) dead `requirePermission` import in 6 support-ticket files [source-only, trivial]; (2) `agent/assignments/{id}/accept`+`/reject` silent no-op — `assignments_update_landlord` RLS has no agent-self UPDATE policy, so the agent's `.update(...)` matches 0 rows and returns `ok({accepted:true})` with no DB change [DB change — agent-self UPDATE policy OR SECURITY DEFINER RPC]; (3) deletion-request schema gap [known — DB migration]; (4) `landlord/verification-cases` POST active-case check non-atomic [DB change — unique partial index]; (5) `student/discover` `perPage` vs `q.perPage` divergence with legacy `per_page` alias [source-only]; (6) `student/discover` sort branches all set the same DB order [source-only]; (7) `verification/cases/[id]/documents` POST storage existence check `list({limit:100})` misses >100 objects [source-only edge].

**Verification (read-only):** 0 source changes (inventory-only); `git diff --check` clean; `tsc --noEmit` 0 errors; `eslint .` 0 errors; secret scan clean. No Vitest run (no source changed — 593/33skip/0fail baseline from Batch 2 unaffected). No live DB verification (RPC behavior confirmed by reading SECURITY DEFINER function bodies in migrations). Inventory script + JSON output are local-only tooling, **not staged**.

**Files (staged + committed):** new `docs/api/API_3_BATCH_3_AUTHORIZATION_INVENTORY.md`; updated `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` (Batch 3 row + §9), `docs/api/API_PROGRAMME_STATUS.md` (this §16). No source-code changes.

**Recommendation to Chief Engineer:** (a) close GAP-1/GAP-2 as "verified adequate — no remediation required"; (b) reallocate Batch 3 effort to Batch 4 (GAP-7 code-only) or Batch 5 (coverage), or to the §7.2 non-auth findings under separate authorization; (c) separately authorize the `account_deletion_requests` schema migration (proposal ready in `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6) and the `agent/assignments` accept/reject RLS fix.

**Authorization state:** Batch 3 inventory/planning only. **No remediation implemented.** Stopping for Chief Engineer review. No merge to `main`, no deploy, no PROD access, no schema/RLS/role/credential changes.

---

## 17. API-3 post-Batch-3 — Agent assignment accept/reject defect investigation (INVESTIGATION DONE, 2026-12-02)

`docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md`. Chief Engineer accepted the Batch 3 authorization inventory and authorized this **focused investigation** of the agent assignment accept/reject silent no-op (Batch 3 §7.2 item 2). Authorization: **investigation and implementation proposal only — no source-code, schema, RLS, migration, or database changes.**

**Preflight recovery.** The starting state initially differed materially (local HEAD `82044bc` was 18 commits behind the expected `d06cd77`; `core.fileMode=true`; `.env.local` mode `755`). After Chief Engineer authorization, three lossless recovery steps were applied (`git merge --ff-only`, `git config --local core.fileMode false`, `chmod 600 .env.local`) — all non-destructive (the ff-merge moved the local pointer forward to the already-pushed remote tip; no commits created or discarded). Re-run preflight passed: local == remote == `d06cd77`; `main`/`origin/main` unchanged at `4f0b87e`; tree clean (2 untracked local-only `gap_f3_*` probes, not staged); `.env.local` `0600` + gitignored; `core.fileMode=false` local-only.

**Confirmed root cause (with evidence).** `POST /api/v1/agent/assignments/[id]/{accept,reject}` return HTTP 200 (`{ data: { accepted: true } }` / `{ rejected: true }`) while the database row is never modified (stays `pending`). Two compounding defects:

1. **No agent-self UPDATE RLS policy.** `property_agent_assignments` has exactly one UPDATE policy, `assignments_update_landlord`, whose `USING`/`WITH CHECK` both require `landlord_user_id = self_profile_id() AND owns_property(...)`. The assigned agent has no UPDATE path. The routes use the RLS-bound typed client (anon key + cookies, not service role), so the `.update(...)` matches zero rows. The routes check `if (error)` only — **no affected-row count check** — and zero-rows-affected is not an error in the PostgREST/Supabase-js contract, so the route proceeds to `ok(...)`. The landlord-side counterpart routes (`landlord/agents/[id]/{approve,revoke}`) use the identical code pattern and **work**, because the landlord has an UPDATE policy — proving the asymmetry is solely the missing agent-self policy.

2. **The audit RPC always fails and the failure is swallowed.** Both routes call `log_audit_event` with `p_action = "assignment.accepted"`/`"assignment.rejected"`. These values are **not members of the `audit_event_type` enum** (which has only `assignment.created`/`approved`/`revoked`). The RPC raises `invalid input value for enum`, but the routes `await` it without checking the return, so the error is swallowed and **no audit row is written** — not a false audit trail, but no audit trail at all. (The historical PGRST203 overload-ambiguity diagnosis is **not** the cause here — migration `0114` already resolved that; live TEST DB confirms exactly 1 `log_audit_event` overload remains.)

**Live TEST DB confirmation (read-only).** A local-only probe (`scripts/batch4_assignment_defect_probe.mjs`, `BEGIN READ ONLY`, not staged) queried `pg_class`/`pg_policy`/`pg_enum`/`pg_proc`/`pg_indexes` against the deployed TEST schema and confirmed: RLS enabled but not forced; 4 policies (no agent-self UPDATE); `audit_event_type` enum lacks `assignment.accepted`/`assignment.rejected`; 1 `log_audit_event` overload; `property_agent_assignments_one_active_per_agent_idx` (migration `0084`) present. No accept/reject operations were run against real assignments (per directive); the absence of the policy + enum values is itself the proof.

**Remediation recommendation — Option A (least privilege).** A narrow `assignments_update_agent_self` UPDATE policy (`using`/`with check` = `agent_user_id = self_profile_id()`) + two enum values + a mandatory app-layer affected-row count check (`count: "exact"`; 0 rows → 409 conflict) + service-role audit write (`serviceClient().rpc("log_audit_event", ...)` with server-derived `p_actor_user_id`, matching the existing service-side audit convention). This is consistent with the working landlord approve/revoke pattern, adds no new privileged function, and fixes the root policy gap. **Option B** (SECURITY DEFINER `accept_assignment`/`reject_assignment` RPC with `FOR UPDATE` + atomic audit) is the valid alternative if strict atomicity of state-transition + audit is required — but it is more code surface, a new privilege-escalation vector, and inconsistent with the landlord-side RLS pattern. Full comparison, migration sketch (`0116_agent_assignment_self_update.sql` + rollback), route-change sketch, atomicity/concurrency analysis, 17-row test matrix, and impact assessment are in the analysis document.

**Verification (this batch):** 0 source changes (investigation-only); 0 schema/RLS/migration/DB changes; read-only TEST DB probe only; `git diff --check` clean. No Vitest run (no source changed — 593/33skip/0fail baseline from Batch 2 unaffected). No accept/reject operations against real assignments. Probe script is local-only tooling, **not staged**.

**Files (staged + committed):** new `docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md`; updated `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` (§9 + footer), `docs/api/API_PROGRAMME_STATUS.md` (this §17). No source-code changes.

**Authorization state:** investigation and proposal only. **No implementation.** Awaiting Chief Engineer authorization for the implementation batch (migration `0116` + route changes + regression tests). Stopping for Chief Engineer review. No merge to `main`, no deploy, no PROD access, no schema/RLS/role/credential changes.

---

## 18. API-3 — Agent assignment accept/reject FINAL DESIGN GATE (Option B selected, 2026-12-02)

Chief Engineer reviewed the published investigation (`b8ab9df`, §17) and accepted its root-cause findings. **Design decision: Option B** — a narrowly scoped atomic SECURITY DEFINER transition function. This is a **design decision, not implementation authorization.**

**What the design gate produced** (`docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md`, updated this revision — new §13 + §14 + §15):
- **§13 — the six §11 questions resolved**, binding inputs to the design: (Q1) agent self-accept is intended, `approved_by`=agent on accept; (Q2) Option B selected; (Q3) **direct INSERT into `audit_logs` inside the SECURITY DEFINER function with a literal action string — NOT `log_audit_event`, NOT an enum change** (audit_logs.action is free-text; no CHECK constraint enforces the enum on the column — verified read-only); (Q4) `FOR UPDATE` row lock serializes concurrent accept/revoke; loser gets explicit 409, not silent 200; (Q5) landlord-side audit gap tracked as follow-up, out of scope; (Q6) reuse GAP-F3 TEST-DB fixtures + Vitest mocks.
- **§14 — final implementation design** covering all eight mandated points: (1) atomic `accept_assignment`/`reject_assignment` with `SELECT ... FOR UPDATE` + explicit `status='pending'` validation; (2) DB-enforced identity via `self_profile_id()` from `auth.uid()` + explicit `agent_user_id = v_actor` check inside the function; (3) full behavior matrix (missing row, unauthorized, invalid state, concurrent, repeated, cross-agent ID manipulation); (4) atomic audit via direct `INSERT INTO audit_logs` (mirrors `approve_verification_case_atomic`, migration `0103`); (5) SECURITY DEFINER safety (fixed `search_path='public','auth'`, `GRANT TO authenticated` + `REVOKE FROM PUBLIC/anon`, no dynamic SQL, single-purpose non-reusable, accepts only assignment id + optional reason); (6) route rewrites — no client-supplied identity/status, **never** HTTP 200 unless RPC committed, stable SQLSTATE-based error mapping, no swallowed errors; (7) migration `0116` + rollback + existing-RLS/constraint review (**zero** policy/constraint changes — no broad agent UPDATE policy, no service-role bypass); (8) 39-row regression matrix (agent isolation, landlord isolation, cross-agent ID manipulation, state transitions, concurrency, audit consistency, no-op prevention, RLS-unchanged assertion).
- **§15 — approval ask.**

**Architecture preserved (per directive):** RLS remains authoritative for ordinary data access; the four existing `property_agent_assignments` policies are **unchanged**. The new function enforces its own narrowly defined authorization because it executes with elevated privileges. **No broad agent UPDATE policy is added. No service-role bypass is added as a shortcut.**

**Verification (this gate):** 0 source changes; 0 schema/RLS/migration/DB changes; read-only inspection only (audit_logs schema/constraints, the `0103` atomic-RPC template, grant conventions, `serviceClient`/`createTypedClient`); no accept/reject operations against real assignments; `git diff --check` clean. No Vitest run (no source changed — 593/33skip/0fail baseline from Batch 2 unaffected).

**Files (staged + committed this gate):** updated `docs/api/AGENT_ASSIGNMENT_ACCEPT_REJECT_DEFECT_ANALYSIS.md` (exec summary, status, new §13/§14/§15), `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` (§9 + footer), `docs/api/API_PROGRAMME_STATUS.md` (this §18). No source-code changes.

**Follow-ups tracked (out of scope, separate authorization):** (1) landlord approve/revoke routes have the same `if (error)`-only no-op risk — migrate to atomic RPCs or add count check; (2) landlord approve/revoke write no audit rows; (3) optional DB-level status-transition trigger (mirroring `verification_cases_guard_status_transition`); (4) `has_active_assignment` downstream regression for self-accepted assignments.

**Authorization state:** IMPLEMENTATION COMPLETE (Chief Engineer authorization granted). Migration `0116` + two route rewrites + shared error-mapping helper + §14.8 regression suite (21 unit + 44 live-DB checks) delivered and verified in the authorized TEST environment only. Verification: tsc clean, eslint clean, production build clean (both routes in manifest), full Vitest suite 614 pass / 33 skip (pre-existing) / 0 fail, `git diff --check` clean, secret scan clean, live-DB matrix 44/44 pass, RLS policy count unchanged at 4 (no broad agent UPDATE added), function owner=postgres + SECURITY DEFINER + fixed search_path + grants verified live. Migration `0116` applied to TEST and recorded in `schema_migrations`; rollback exercised and re-applied. No PROD changes (TEST-only; `db_connect.py` safety layer refuses non-TEST DSNs). Awaiting Chief Engineer final acceptance. No merge to `main`, no deploy, no PROD access, no schema/RLS/role/credential changes beyond the TEST-applied `0116`.

**Follow-ups tracked (out of scope, separate authorization):** (1) landlord approve/revoke routes have the same `if (error)`-only no-op risk — migrate to atomic RPCs or add count check; (2) landlord approve/revoke write no audit rows; (3) optional DB-level status-transition trigger; (4) `has_active_assignment` downstream regression for self-accepted assignments; (5) pre-existing npm audit moderate in `next` (not introduced by this batch).

---

*End of programme status report. Stages 0-2 complete and verified; Stage 3 assessment delivered and Batches 1, 2, 3 (+3.1), 4, 5, 5.1, 6 implemented, committed and pushed (Batch 3 = `b143e41`; Batch 3.1 = `65d336d`; Batch 4 = `d91df5b`; Batch 5 = `9bf2d49`; Batch 5.1 = `fecdd67`; Batch 6 = this task). A final acceptance audit (`API_FINAL_ACCEPTANCE_REPORT.md`) returned ACCEPTED WITH CONDITIONS; the two in-scope conditions (P2-1 support-ticket dead code, D-1 stale publication text) were corrected in a remediation commit. GAP-F3 FINAL (`docs/api/GAP_F3_FINAL_ACCEPTANCE.md`) closed the KYC-to-booking workflow, remediated the approval-audit + booking-audit defects (migrations 0114 + 0115), fixed the booking POST response, updated stale integration tests, and declared API-1 READY FOR API-2. API-2 Batch 1 (`docs/api/API_2_BATCH_1_REPORT.md`) eliminated 10 error-message leaks across 9 routes with 12 new unit tests; API-2 Batch 2 (`docs/api/API_2_BATCH_2_REPORT.md`) remediated admin search injection + admin query validation across 8 routes with 2 new shared helpers and 30 new unit tests; API-2 Batch 3 (`docs/api/API_2_BATCH_3_REPORT.md`) remediated swallowed read errors + unchecked audit/persistence RPCs across 17 routes with 26 new unit tests; API-2 Batch 3.1 (`docs/api/API_2_BATCH_3_1_REPORT.md`) closed the M-A4 verification state-machine gap and the M-A5 payment-retry idempotency gap with 16 new unit tests and admin HTTP back to 26/0 — Batch 3 accepted; API-2 Batch 4 (`docs/api/API_2_BATCH_4_REPORT.md`) closed M-X1–M-X6 + L-7 (admin message leaks + miscellaneous validation) across 13 routes with 29 new unit tests, full unit suite 381/0, admin HTTP 26/0 — Batch 4 accepted; API-2 Batch 5 (`docs/api/API_2_BATCH_5_REPORT.md`) closed L-6 (wildcard-select compatibility) across the 3 admin/finance routes — `ledger`+`payouts` narrowed to explicit column lists preserving every frontend-consumed field, `transactions/[id]` `payment_attempts` narrowed to drop 3 Paystack provider-secret fields, remaining wildcards retained with documented dependency — 15 new unit tests, full unit suite 396/0, admin HTTP 26/0 — Batch 5 accepted; API-2 Batch 5.1 (`docs/api/API_2_BATCH_5_1_REPORT.md`) verified the three retained nested wildcards in `transactions/[id]` and narrowed all of them to explicit allowlists after a column-by-column review found `bookings.student_id` (student PII), `bookings.notes`, `bookings.cancelled_by`, and `booking_financial_allocations.allocation_snapshot` (redundant jsonb snapshot) were inappropriately exposed — 6 new select-string unit tests, full unit suite 402/0, admin HTTP 26/0 — Batch 5.1 accepted, retained-wildcards carryover closed; API-2 Batch 6 (`docs/api/API_2_BATCH_6_REPORT.md`) closed the final consistency findings L-1–L-5, L-8, L-9 + M-X7 (pagination helper adoption, uuid path validation, koboAmount reuse, auth-gate alignment, dashboard bounded queries + error checks) across 18 routes, plus the two tracked silent-swallow carryovers (`admin/risk/flags` GET, `admin/finance/transactions` LIST) — 24 new focused unit tests, full unit suite 426/0, admin HTTP 26/0 — Batch 6 accepted. **API-2 COMPLETE.** API-3 Batch 1 (`docs/api/API_3_BATCH_1_STRUCTURED_LOGGING_REPORT.md`) introduced the structured-logging foundation (pino 9.14.0 + pino-pretty 11.3.0, MIT, 0 advisories) with two-layer redaction + safe error serialization, integrated into `withErrorHandling`/`apiHandler` with one shared per-request correlationId, adopted on a 4-route pilot (`me`, `admin/overview`, `public/properties`, `student/notifications`) — 38 new tests (30 logger + 8 pilot), full safe Vitest suite 553/33skip/0fail, typecheck/lint/diff/secret-scan/dep-audit/build/bundle-inspection clean, 0 client-bundle logger leakage — Batch 1 accepted, stopping for Chief Engineer review before Batch 2. API-3 Batch 2 (`docs/api/API_3_BATCH_2_MIDDLEWARE_REPORT.md`) extended the pre-existing Next.js 16 `src/proxy.ts` (middleware.ts deprecated→renamed in v16) to add `/api/v1/*` defense-in-depth 401 (the core GAP-5 gap — previously all `/api/` was short-circuited with no auth check), refined the matcher to exclude `api/public|api/webhooks|api/cron|api/internal` while keeping `/api/v1` matched, preserved existing session refresh + protected-page redirect + CSP nonce + F-03 open-redirect validation, Node.js runtime (default, correct for Supabase SSR), proxy does NOT check permissions/roles/account-status (per-route `requirePermission`/`requireAccountActive` + RLS remain authoritative) and does NOT trust client-supplied roles — 40 new proxy tests (first-ever coverage) across 14 groups, full safe Vitest suite 593/33skip/0fail, typecheck/lint/diff/secret-scan/build/bundle-inspection clean, 0 client-bundle proxy leakage, proxy registered `nodejs` runtime + correct matcher in build manifest — Batch 2 accepted, stopping for Chief Engineer review before Batch 3. API-3 Batch 3 (`docs/api/API_3_BATCH_3_AUTHORIZATION_INVENTORY.md`) re-inventoried all 192 routes from current source: GAP-1=38 (unchanged) but **0 genuine authorization gaps** (every route has legitimate RLS self-scope / SECURITY DEFINER RPC / explicit in-app ownership check), GAP-2=**2 (not 6 — API-1C/API-2 remediated 4)** both intentional (`me/permissions` = Phase 1 fix, `student/overview` = own-row reads), `student/account/deletion-request` is a known non-functional schema gap (table+RPCs absent — `API_FINAL_ACCEPTANCE_REPORT.md` §9.1) not a new defect — 0 source changes (inventory-only), `git diff --check`/tsc/eslint/secret-scan clean, no Vitest run (baseline unaffected), 7 non-auth findings documented for separate authorization — Batch 3 inventory complete, **no authz remediation required**, stopping for Chief Engineer review. The deletion-request schema gap, `verification.review_started` enum, API-1B handler expansion, and operator go-live remain separate authorizations. Production readiness is NOT declared.*
