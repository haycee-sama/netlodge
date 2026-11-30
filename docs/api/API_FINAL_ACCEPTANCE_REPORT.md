# NetLodge API Programme — Final Acceptance Report

**Programme:** Close API-1A, Execute API-1B, Prepare/Implement API-1C (Batches 1, 2, 3)
**Audit type:** Read-only final acceptance audit, followed by an authorized remediation of the two in-scope findings (P2-1, D-1)
**Auditor:** Engineering (automated)
**Date:** 2026-11-29 (audit); 2026-11-29 (remediation)
**Branch audited:** `feature/api-programme-1a-1b-1c`
**Audit baseline commit:** `ba5c331fd85454a6aca50951e588658fac3666c3`
**Post-remediation commit:** `fix(api): resolve final acceptance findings` (pushed to `origin/feature/api-programme-1a-1b-1c`)
**Status:** **ACCEPTED** (in-scope conditions remediated; production-readiness gates remain separate)

> This report was first produced by an audit-only task, which returned **ACCEPTED WITH CONDITIONS**. The operator then authorized remediation of the two findings within the programme's no-DB-changes scope: P2-1 (support-ticket authorization dead code) and D-1 (stale Batch 3 publication documentation). Both were corrected, verified, committed as `fix(api): resolve final acceptance findings`, and pushed to `feature/api-programme-1a-1b-1c`. No migration, RLS policy, role, grant, environment variable, or credential was modified. No merge into `main`, no deployment, and no further implementation batch was performed. The pre-existing mode-only working-tree drift (~873 files, executable-bit `100644 → 100755`, zero content changes) was inspected and left untouched. Production readiness is **not** declared: GAP-F3, live integration validation, the deferred account-deletion schema, and explicit go-live authorization remain separate gates.

---

## 1. Executive summary

The NetLodge API programme delivered three stages on a single feature branch and published them as four commits. API-1A established a credible automated test foundation (Vitest unit layer, mocked auth, kobo/HMAC/correlation-ID contracts). API-1B piloted a thin `apiHandler` orchestrator on 3 routes with no contract or authorization regression. API-1C shipped three hardening batches: public-route IP rate limits, service-role access reductions with a CI allowlist test, and authorization backstops plus differentiated rate-limit tiers.

The engineering quality of the programme is high: the security-critical patterns (PBAC-first authorization, RLS as the authoritative boundary, kobo-integer money, HMAC-signed webhooks, fail-closed mutation rate limiting) are real and verified. Post-remediation the full safe unit suite passes (246 / 33 skipped / 0 failed), typecheck and lint are clean, and no live secrets are tracked.

The audit found **one functional defect** introduced by Batch 3 (the support-ticket queue-scope "defense-in-depth" check was structurally unreachable dead code — P2-1) and **one documentation defect** (the programme's own status doc and the Batch 3 report stated Batch 3 was "pending commit/push" when it was in fact committed and pushed at `ba5c331` — D-1). **Both in-scope findings have been remediated** in commit `fix(api): resolve final acceptance findings`: the unreachable `checkPermission` branches were removed from both support-ticket routes (RLS remains the authoritative boundary, no access widened), the misleading comments were replaced with honest RLS-documented explanations, the 2 unreachable assigned-only tests were removed and 4 real-contract tests added (20 Batch 3 tests, all green), and every stale publication-status statement was corrected in the Batch 3 report, the security assessment, and the programme status doc. Several **pre-existing, non-blocking** findings remain open (raw `error.message` leakage in 4 non-programme routes, 2 student financial routes with no explicit `requirePermission`, `me/*` routes with no rate limit, fixture-role gaps, no notification unit mocks). None of the pre-existing findings were introduced by this programme; they are recorded for a future remediation batch.

The deferred `student/account/deletion-request` schema gap is confirmed: the table and both RPCs are absent from all migrations and `database.types.ts`, so the route is non-functional regardless of client. The Batch 3 report's DB-change proposal is complete and sound; it awaits separate authorization.

**Formal decision: ACCEPTED.** With P2-1 and D-1 remediated, the programme's in-scope acceptance conditions are closed. Production readiness is **NOT** granted: it remains gated on (a) closing the deferred account-deletion schema gap (separate DB authorization), (b) executing the live-environment integration suites (currently blocked by GAP-F3 and the no-live-test safety rule), and (c) the operator's separate go-live authorization. Local tests passing is necessary but not sufficient.

---

## 2. Verified Git publication history

### 2.1 Branch and HEAD

| Item | Value | Source |
|---|---|---|
| Active branch | `feature/api-programme-1a-1b-1c` | `git branch --show-current` |
| Local HEAD | `ba5c331fd85454a6aca50951e588658fac3666c3` | `git rev-parse HEAD` |
| Remote HEAD (`origin/feature/api-programme-1a-1b-1c`) | `ba5c331fd85454a6aca50951e588658fac3666c3` | `git rev-parse origin/...` |
| Local `main` | `4f0b87e46e3160cf091522e765dc5d666b6add00` | `git rev-parse main` |
| Remote `main` (`origin/main`) | `4f0b87e46e3160cf091522e765dc5d666b6add00` | `git rev-parse origin/main` |

**Local and remote feature HEAD match. Local and remote `main` match. `main` is unchanged throughout the programme.**

### 2.2 Commit ancestry (verified with `git merge-base --is-ancestor`)

```
4f0b87e  (main, unchanged)  — Merge API-1A test foundation
   │
   └── a7ffcb0  feat(api): complete API-1A foundation and API-1B handler pilot
        │
        └── b913915  feat(api): add IP rate limits to public routes            [API-1C Batch 1]
             │
             └── 2363e38  feat(api): enforce service-role access controls      [API-1C Batch 2]
                  │
                  └── ba5c331  feat(api): complete API-1C security hardening   [API-1C Batch 3] = HEAD
```

`git rev-list --left-right --count main...HEAD` → `0  4` (main is 0 ahead, feature is 4 ahead). All four programme commits are descendants of `main`; `main` is an ancestor of HEAD. Ancestry is clean and linear — no merges, no rebases, no force-push evidence.

### 2.3 API-1A / API-1B publication history

API-1A and API-1B were merged in a single combined commit `a7ffcb0` ("complete API-1A foundation and API-1B handler pilot"). Its own ancestry contains the test-foundation commits (`c4c3dc0` automated foundation, `76e5353` live execution) merged from `feature/api-1a-test-foundation` and then merged into `main` as `4f0b87e`. The feature branch therefore carries the full API-1A/1B history forward.

### 2.4 Working-tree status

- `git status --porcelain` → 873 modified files, **0 content changes** (`git diff -G.` finds zero files with content diffs; `git diff --stat` shows `0 insertions, 0 deletions` across all 873).
- `git diff --summary` confirms every change is a mode-only drift `100644 → 100755` (pre-existing executable-bit drift, unrelated to this programme). Per the audit directive, this drift was **not** cleaned, staged, or committed.
- No untracked programme files. No `.env*` files tracked (only `.env.example`; `.env.local` is gitignored at `.gitignore:34`).

### 2.5 Discrepancies between earlier reports and actual Git history

| # | Earlier report claim | Actual Git history | Severity |
|---|---|---|---|
| D-1 | `API_PROGRAMME_STATUS.md` §6 and §8, and `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §12, state Batch 3 is **"pending commit/push"** with HEAD still at `2363e38`. | Batch 3 **is** committed (`ba5c331`, 2026-11-29 07:06:28 UTC) and **is** pushed to `origin`. HEAD = `ba5c331`. | **Documentation defect.** The implementation reports were written *before* the commit/push and not updated afterwards. The code and history are correct; only the report's publication-status text is stale. |
| D-2 | `API_1A_ACCEPTANCE_REPORT.md` §4.1 inventories 7 unit test files; the repo now has 12. | The 5 extra files (`batch2-service-role`, `batch3-security-hardening`, `public/rate-limit`, `service-role-allowlist`, `pilot-routes`) were added by API-1B/API-1C after API-1A closed. | Informational. The API-1A report is a point-in-time snapshot; later batches grew the suite. No factual error in the 1A claims. |
| D-3 | `API_PHASE_0_TEST_BASELINE.md` claims "zero tests existed" pre-API-1A. | `API_PHASE_1A_TEST_STRATEGY.md` retracts this: 24 HTTP integration suites existed in `scripts/tests/`. | Informational, already self-corrected in a later doc. |

No discrepancy was found in the *code* versus the *security claims*. The single material discrepancy (D-1) is a stale publication-status sentence; it does not affect any security conclusion.

---

## 3. API-1A acceptance assessment

### 3.1 Acceptance criteria verification

| Criterion | Verdict | Evidence |
|---|---|---|
| Reliable unit/integration/e2e commands | **MET** | `package.json`: `test:unit` (vitest run), `test:unit:coverage`, `test:ci` (typecheck+lint+coverage), `test:e2e` (playwright). `test:integration` is a documented no-op echo pointing to `scripts/tests/run-*.sh` (live-env runners). All clean from a clean checkout. |
| Reusable authenticated-user fixtures | **PARTIAL** | `src/__tests__/helpers/fixtures.ts` provides `activeStudent`, `activeLandlord`, `activeAgent`, `rootAdminWithMfa`, `rootAdminWithoutMfa`, `superAdmin`, `financeAdmin`, `suspendedUser`, `unverifiedUser`, `anonymousUser`. **Missing dedicated factories** for `support_staff`, `verification_officer`, `referrer`, `risk_admin`, `manager` (listed in the file's role comment but no factory builds them). |
| Ownership + agent-assignment scenarios | **MET** | `authorization.test.ts` (44 tests): `requirePropertyOwnership` (404 concealment), `requirePropertyManagement` (owner OR assignment), `requireActiveAssignment` (denies landlord-owner — ownership ≠ assignment). |
| Verification-status + permission scenarios | **MET** | `requireAccountActive` (suspended/deactivated/banned → 403), `requirePermission`/`requirePermissionAnyOf` (PBAC), `requireRole` (RBAC), `requireMfa`/`requireMfaForRootAdminTarget`. 27 mocked authz scenarios pass. |
| Safe DB test strategy | **MET** | `mock-supabase.ts` (zero DB, zero network); `blocked.test.ts` integration stubs `.skip`; unit tests read no env vars and delete `UPSTASH_*` in `beforeEach`. No destructive ops, no PROD. |
| Provider mocks (Paystack HMAC, email/SMS) | **PARTIAL** | Paystack HMAC fully mocked (`paystack/server.test.ts`, 42 tests, `createHmac` SHA-512). **Email/SMS/push have zero unit mocks** — `src/lib/notifications/*` is exercised only via live integration suites. Documented non-blocking gap. |
| Critical regression coverage | **MET** | Auth (44 tests), kobo math (`validation.test.ts`, 28 tests), HMAC (42 tests), rate-limit tiers (`rate-limit.test.ts`, 8 tests). Booking/ledger *live* coverage blocked by GAP-F3. |
| Unit/integration/e2e separation | **MET** | Three layers, three runners: Vitest unit (`src/__tests__/`), custom `npx tsx`+`check()` integration (`scripts/tests/`), Playwright e2e (script present, no specs — GAP-D1). `vitest.config.ts` excludes `scripts/tests/`. |
| Correlation IDs and error contracts | **MET** | `response.ts` `correlationId()` generator + `{ error: { code, message, correlationId, details? } }` envelope; `errors.ts` `statusFor(code)` mapping; 19 stable error codes; tested via `assertHasCorrelationId`. |
| Financial amount representation | **MET** | `validation.ts`: `koboAmount` (non-negative integer), `nairaToKobo` (`Math.round(n*100)`), `koboToNaira`; header comment pins the "kobo at the DB/API boundary" rule; 28 validation tests. |
| Documented live-env gaps | **MET** | `API_PHASE_1A_KNOWN_GAPS.md` classifies GAP-F1 (KYC 500), GAP-F2 (seed ordering), GAP-F3 (booking RPC 500 — critical), GAP-D1/D2/D3, GAP-O1–O5. `API_PHASE_1A_TEST_RESULTS.md` §9 lists what was NOT run and why. |

**API-1A acceptance: 9/11 criteria fully MET, 2 PARTIAL (fixture-role completeness, notification mocks) — both documented non-blocking gaps.** API-1A is accepted as a foundation milestone.

### 3.2 Foundation strengths

- The kobo-integer money contract is enforced at the validation boundary and tested — the single most important financial-integrity control.
- The Paystack HMAC verification is timing-safe (`timingSafeEqual` with length-mismatch guard) and exercised by 42 unit tests covering valid/invalid/empty/malformed signatures.
- The error envelope never leaks stack traces, hints, or codes by default; `withErrorHandling`'s catch-all returns a generic `internal_error`.
- The mocked-authz layer lets the team assert authorization *denials* (404 concealment, 403 missing-permission) without a live DB — a genuinely useful regression net.

### 3.3 Foundation weaknesses (non-blocking, documented)

1. **Notification mocks absent.** Email/SMS/push paths are only tested live. A future mock layer would close the last provider-mock gap.
2. **Fixture roles incomplete.** Support, verification, referrer, risk, manager roles lack dedicated factories; tests that need them inline-mock the role. Adding factories would reduce duplication.
3. **`test:integration` is a no-op echo.** Misleadingly named; a future task should either wire it to the `scripts/tests/run-*.sh` runners or rename it.
4. **GAP-F3 blocks live booking/payment/ledger integration.** The `create_booking` RPC returns 500, which blocks 9 integration suites and the Paystack e2e. This is the single largest test-coverage gap and is *not* an API-programme responsibility — it predates the programme.

---

## 4. API-1B acceptance assessment

### 4.1 Handler design (`src/lib/api/handler.ts`, 175 lines)

The `apiHandler(options, handler)` is a **thin orchestration layer**, not a re-implementation of security. Verified in source:

- It wraps the route body in the existing `withErrorHandling` (error envelope, correlation ID, no leak).
- Auth is delegated: `auth:"required"` → `requireAuth()` or `requirePermission(code)`; `"optional"` → `getCurrentUser()`; `"none"` → skip. Identity is always session-derived.
- Rate limiting is delegated to `enforceRateLimit(\`${identity}:${key}\`, tier)`; identity key is `profileId` when authenticated, `ip:${getClientIp(request)}` for anonymous.
- Body/query validation is delegated to Zod `safeParse` with the standard `validation_failed` envelope on failure.
- The Supabase client is always `createTypedClient()` (RLS-on, cookie session). The handler **never** instantiates `serviceClient` and **never** bypasses RLS.
- Resource-specific authorization (`requirePropertyOwnership`, `requirePropertyManagement`, `requireActiveAssignment`, the new Batch 3 `assertCanManageTargetUser`) stays **inside the route body** — it is not generalized into the handler. This preserves the established "DB is the final boundary; app checks are defense-in-depth" model.

**The handler does not weaken any existing authorization and does not change business behaviour.** This is the core API-1B exit criterion (B5) and it is met.

### 4.2 Pilot routes (3)

| Route | Configuration exercised |
|---|---|
| `GET /api/v1/me` | `auth:"required"`, no permission, no rate-limit, no body — minimal handler shape |
| `GET /api/v1/landlord/properties` | `auth:"required"` + `permission` + `rateLimit:{tier:"read"}` — the most common route shape |
| `POST /api/v1/landlord/properties/[propertyId]/units` | `bodySchema` + `rateLimit:{tier:"mutation"}` + resource-specific `requirePropertyManagement` retained in the body |

The pilot deliberately avoided payment, webhook, cron, internal-worker, and high-risk finance routes. The 11 webhook/cron/internal routes are explicitly excluded from the `apiHandler` pattern.

### 4.3 Regression coverage

`src/__tests__/app/api/v1/pilot-routes.test.ts` (14 tests) covers the full per-route matrix: unauth (401), unauthorized (403), authorized success, invalid body (400), missing resource (404), correlation-ID presence, and no-leak assertions. The full unit suite post-pilot was 188 / 33 skipped / 0 failed.

### 4.4 Exit criterion B5

All six B5 sub-criteria are met: handler documented, pilots use it, response contracts preserved, authorization preserved, regression tests pass, exceptions documented. **Expansion to the remaining ~177 eligible routes was correctly NOT authorized** and remains a future task.

**API-1B acceptance: ACCEPTED.** The pilot proves the pattern without rolling it out prematurely.

---

## 5. API-1C acceptance assessment

### 5.1 Batch 1 — Public-route IP rate limiting

**Verified implementation:**
- All 8 `public/*` routes now call `enforceRateLimit("ip:<getClientIp(request)>:public:<route>", "read")` as the **first** action inside `withErrorHandling`, before any validation or DB work. Confirmed by reading each route file.
- `src/lib/api/client-ip.ts` is the single source of truth for IP extraction (`x-forwarded-for` first hop → `x-real-ip` → `"unknown"`; never throws). `handler.ts` imports the same helper — no duplication.
- `rate-limit.ts` was **not** modified in Batch 1 (the security-critical module stayed untouched; the 60/min `read` tier was reused).
- `src/__tests__/app/api/public/rate-limit.test.ts` (21 tests) covers all 8 routes, key derivation, and the fail-open branch.

**Auth/recovery sub-item:** verified — no app-layer auth/recovery API routes exist (Supabase Auth handles these client-side). The Batch 1 report correctly resolves this to "no app-layer routes to tighten."

**Accepted deviation:** 60 req/min uniformly (assessment proposed 120/min for pricing/faqs). Operator-approved simplification; flagged as a Batch 3 tuning candidate (which Batch 3 then partially addressed — see 5.3).

**Batch 1 verdict: ACCEPTED.** Low-risk, high-value; closes the primary anonymous scraping surface.

### 5.2 Batch 2 — Service-role access reductions

**Verified implementation:**
- **12 REPLACEABLE swaps** (`serviceClient` → `createTypedClient`) where RLS + existing `require*` checks correctly scope the operation. Each swap is documented with the RLS policy that makes it safe.
- **1 NEEDS_AUTHZ fix:** `landlord/.../units/[unitId]/occupants` — a `unitId`→`propertyId` ownership pre-check was added before any service-client use, closing a cross-tenant booking-count leak. This is a genuine authorization fix, not just a client swap.
- **12 REQUIRED_LEGITIMATE routes kept** on service-role with documented reasons (cross-tenant profile joins, service_role-only RPCs, private-bucket signed URLs, admin-only-delete RLS, no-anon-read config table, cross-tenant aggregates).
- **1 deferred:** `student/account/deletion-request` — schema gap, not a service-role issue (see §9).
- **Type-drift fixes** in `database.types.ts` (`universities.slug`, `message_attachments`, `review_images`) — minimal, reviewable additions matching the migration column definitions, unblocking the swaps without a full `supabase gen types` regeneration.
- **CI allowlist test** (`src/__tests__/app/api/service-role-allowlist.test.ts`): fails if `serviceClient` is imported outside `cron/`, `internal/`, `webhooks/`, `v1/admin/`, or the explicit 15-entry non-admin allowlist. Also catches stale allowlist entries and guards the importer count (38–42). This is a strong regression net.

**Assessment-claim correction (verified):** the assessment's "favourites has a slug column" rationale was indeed incorrect; the real type-drift was `universities.slug`. Batch 2's correction is accurate.

**Batch 2 verdict: ACCEPTED.** The allowlist test is the durable control; the swaps narrow the privileged surface without breaking legitimate cross-tenant operations.

### 5.3 Batch 3 — Authorization backstops and rate-limit hardening

#### 5.3.1 Admin user-status privilege-escalation backstop — **ACCEPTED**

`src/app/api/v1/admin/users/[id]/status/route.ts` now calls `assertCanManageTargetUser(actorProfileId, targetUserId)` after `requirePermission("admin.users.manage")` and the self-suspension guard, before any state mutation. The helper:

1. Calls the existing `has_role()` SECURITY DEFINER RPC (migration 0012) to read the **target's** `root_admin` status.
2. If the target is not `root_admin`, returns `true` (`admin.users.manage` is sufficient).
3. If the target is `root_admin`, calls `has_role()` again for the **actor**; only a `root_admin` actor may proceed.

This mirrors exactly how `assign_role`/`revoke_role` (migrations 0028/0029) protect `root_admin` from non-`root_admin` actors. It introduces **no new permission code, no numeric rank system, no role-taxonomy change, no new RPC**. The actor identity is always session-derived; the target's role is read from trusted server-side `user_roles`. Client-supplied role/rank/user ids are never trusted (the check fires before body parse). RLS (`profiles_update_admin`) remains the final boundary; this is defense-in-depth.

**Verified workflows preserved:** any admin on a non-root target → allowed; root_admin on root_admin → allowed; root_admin on non-root → allowed; non-root on root → **403**.

**Verdict: ACCEPTED.** This is a genuine, model-consistent privilege-escalation fix.

#### 5.3.2 Support-ticket queue scoping — **DEFECT FOUND (P2), REMEDIATED**

The Batch 3 report (§4, original) claimed defense-in-depth app-level pre-checks on the list and detail routes using `checkPermission("support.tickets.read")` to restrict callers without that permission to assigned-to-self / requester-or-assigned tickets.

**The defense-in-depth logic was structurally unreachable dead code.** Both routes called `requirePermission("support.tickets.read")` as their **first** authorization step. `requirePermission` **throws `AuthError(403)`** if the permission is not held (verified in `src/lib/auth/authorization.ts:99-112`). Therefore, by the time the route reached `const canReadAllQueue = await checkPermission("support.tickets.read")`, the caller **necessarily** held the permission, and `checkPermission` could only ever return `true`. The `if (!canReadAllQueue)` branches (the `.eq("assigned_to", profileId)` filter on the list, the `.or(requester_id.eq...,assigned_to.eq...)` filter on the detail) **never executed**.

**Impact:** The routes were **not less secure** than before Batch 3 — RLS (`support_tickets_select`, migration 0054) remained the authoritative boundary and correctly scopes requester/assigned-to-self/`support.tickets.read`-holder. The defect was that the advertised "defense-in-depth" layer was illusory: if a future RLS regression widened `support_tickets_select`, the app-level pre-check would **not** have caught it, because it never ran. The 6 regression tests that asserted the assigned-only filter was applied were testing mocked behaviour that the real code path cannot reach.

**Root cause:** `checkPermission` was used where the route needed a *different* scoping dimension (e.g. "is this caller a `support_admin`/`support_supervisor` with full-queue access, vs. an ordinary requester/assignee?"). Because `support_staff` is not seeded in `reference_data.sql` (only `support_admin` and `support_supervisor`), every support actor in the data model holds `support.tickets.read`, so the binary `requirePermission` vs `checkPermission` distinction collapses to "always true."

**Remediation (applied in commit `fix(api): resolve final acceptance findings`):** Option (a) from the original recommendation was implemented — the dead `checkPermission` branches and the misleading "defense-in-depth" comments were removed from both routes. Both routes now call `requirePermission("support.tickets.read")` and apply no application-level scope filter; row visibility is left to the RLS policy `support_tickets_select` (migration 0054), which is the authoritative boundary. The `unassigned_only` list filter is now unconditionally meaningful (it was previously gated on the unreachable flag). On the detail route, an absent ticket (RLS-concealed or genuinely missing) still maps to 404 `not_found` (concealment), preserving the existing contract. The 2 unreachable assigned-only tests were removed and 4 real-contract tests added (unauthorized-caller 403 for list and detail, unassigned_only filter, absent-ticket 404); the 2 full-queue-reader tests were retained with stronger no-scope-filter assertions. The Batch 3 report §4, the security assessment §8, and the programme status doc were corrected to remove the over-claim. **No access was widened and no RLS protection was weakened.**

**Future work (documented, not implemented):** a genuine application-level assigned-staff workflow distinct from full-queue `support.tickets.read` readers cannot be safely introduced under the existing permission model without a new role/permission, which is outside the no-DB-changes boundary. It is recorded as a separate future task in §11.

**Verdict: ACCEPTED.** The defect is remediated; the routes are honestly documented as RLS-only (verified correct).

#### 5.3.3 Expensive-read rate-limit tier — **ACCEPTED**

`src/lib/api/rate-limit.ts` adds an `expensive_read` tier (10/min, fail-open, Redis prefix `netlodge:expensive_read`), symmetric with the existing `mutation`/`read` structure. No new provider, no new dependency, no rewrite. The `mutation` fail-closed guarantee is unchanged and re-verified by the regression tests.

Applied to 5 aggregate/dashboard routes (verified by reading each): `admin/finance/overview`, `admin/operations/overview`, `admin/overview`, `support/operations/metrics`, `support/operations/workload`. The narrower finance list/report routes (`ledger`, `reconciliation`, `transactions`, `commissions`, `payment-exceptions`) correctly remain on the standard `read` tier — they are paginated list reads, not multi-table aggregates.

Both new tiers fail open (like `read`): a Redis outage must not take admin dashboards or public catalog routes offline. This is the correct trade-off for read-only routes.

#### 5.3.4 Public pricing rate-limit tier — **ACCEPTED**

`public/pricing` switched to a new `public_read` tier (120/min, fail-open, prefix `netlodge:public_read`). Rationale is sound: pricing is a single cheap config read (two cached RPC calls with hardcoded fallback defaults) backing multi-property browsing; 60/min was over-restrictive.

#### 5.3.5 FAQ limit rationale — **ACCEPTED**

`public/faqs` stays on the standard `read` tier (60/min). The route file now carries an inline rationale comment: the FAQ payload is a static 10-row in-memory array (near-zero compute/DB cost), so a higher ceiling would buy nothing for legitimate users while widening the scraping surface. The decision to raise pricing but not FAQ is justified and documented.

#### 5.3.6 Deferred account-deletion schema gap — **CONFIRMED, see §9**

#### 5.3.7 Batch 3 verdict: **ACCEPTED** (post-remediation)

The privilege-escalation backstop (5.3.1), the rate-limit tiers (5.3.3–5.3.5), and the FAQ rationale are all sound. The P2-1 support-ticket dead-code defect (5.3.2) was remediated in commit `fix(api): resolve final acceptance findings`; the D-1 stale publication text was corrected in the same commit. No conditions remain within the programme's no-DB-changes scope.

### 5.4 Documentation accuracy vs. implementation

| Doc claim | Implementation reality | Match? |
|---|---|---|
| `assertCanManageTargetUser` mirrors assign/revoke root_admin protection | Verified — uses `has_role()`, no new permission/rank/RPC | ✓ |
| RLS `support_tickets_select` already scopes correctly | Verified — migration 0054:261, requester OR assigned-to-self OR `support.tickets.read` holder | ✓ |
| App-level pre-check is "defense-in-depth" on support routes | **Was dead code** — `checkPermission` after `requirePermission` was always true. **Remediated**: dead branches removed; routes now RLS-only (verified correct). Doc over-claim corrected. | ✓ (post-remediation) |
| `expensive_read` 10/min fail-open on 5 routes | Verified — all 5 route files + rate-limit.ts | ✓ |
| `public_read` 120/min fail-open on pricing | Verified — pricing route + rate-limit.ts | ✓ |
| FAQ kept at `read` 60/min with rationale | Verified — faqs route comment | ✓ |
| `account_deletion_requests` table + RPCs absent | Verified — only audit-log enum mention; no table/RPC in migrations or types | ✓ |
| Batch 3 "pending commit/push" | **Was stale** — committed at `ba5c331`, pushed to origin. **Remediated**: all stale publication-status text corrected in Batch 3 report, security assessment, and programme status doc. | ✓ (post-remediation) |

---

## 6. Cross-programme security findings

### 6.1 Route inventory (191 routes, exact counts)

| Prefix | Count | Notes |
|---|---|---|
| `public/` | 8 | All rate-limited (Batch 1) |
| `v1/` | 172 | Authenticated API |
| `cron/` | 9 | All cron-secret gated |
| `webhooks/` | 1 | Paystack, HMAC-signed |
| `internal/` | 1 | `x-worker-secret` gated |

### 6.2 Authentication and authorization coverage

| Pattern | Route count | Assessment |
|---|---|---|
| `requirePermission` (PBAC) | 107 | Primary pattern — strong |
| `requirePermissionAnyOf` | 7 | Multi-permission OR — strong |
| `requireAccountActive` | 42 | Account-state gate — strong |
| `requirePropertyManagement` | 13 | Resource ABAC — strong |
| `requireActiveAssignment` | 5 | Agent-assignment ABAC — strong |
| `requireAuth` only (no permission) | 4 | Identity-only — see 6.3 |
| `getCurrentUser` (optional) | 1 | Public-personalization — acceptable |
| `requireRole` / `requirePropertyOwnership` / `requireMfa` | 0 calls | **Defined but unused** — dead helpers (see 6.7) |
| `createTypedClient` (RLS-on) | 158 | Correct default |
| `serviceClient` (RLS bypass) | 38 | 11 system + 14 admin + 13 explicit non-admin (Batch 2 allowlist) |

### 6.3 Findings (classified)

#### P0 — Critical
**None.** No route relies solely on RLS for a financial/booking/ownership mutation without an application-level `require*` check. The DB is correctly the *final* boundary, not the *only* one. Financial mutations all have `requirePermission` + RLS; the webhook is HMAC-signed; cron routes are cron-secret gated.

#### P1 — High
**None introduced by this programme.** Two pre-existing P1-adjacent items are recorded below under P2/P3 because they are mitigated by RLS and identity checks, but they warrant a future hardening pass.

#### P2 — Medium

| ID | Finding | Evidence | Introduced by programme? |
|---|---|---|---|
| P2-1 | **~~Batch 3 support-ticket defense-in-depth was dead code.~~** `checkPermission("support.tickets.read")` after `requirePermission("support.tickets.read")` was always true; the assigned-only branches never executed. RLS scoped correctly, so this was an over-claim, not a live vuln. **REMEDIATED** in commit `fix(api): resolve final acceptance findings`: dead branches removed from both routes, routes now RLS-only (verified correct), 2 unreachable tests removed + 4 real-contract tests added (20 Batch 3 tests green), doc over-claim corrected. | `src/app/api/v1/support/tickets/route.ts`; `src/app/api/v1/support/tickets/[id]/route.ts`; `src/lib/auth/authorization.ts:99-112` | **Yes (Batch 3); remediated.** See §5.3.2. |
| P2-2 | **2 student-facing financial routes call no `requirePermission`.** `student/payments/[id]/retry` and `student/refunds` rely on `requireAccountActive` + RLS only. They are scoped correctly by RLS (`requester_id = self`), but lack an explicit permission code, inconsistent with the PBAC-first norm. | `src/app/api/v1/student/payments/[id]/retry/route.ts`; `src/app/api/v1/student/refunds/route.ts` | No (pre-existing). |
| P2-3 | **Raw `error.message` leaked to clients in 4 routes.** Postgres error messages are interpolated into `fail()` responses. | `student/bookings/route.ts:108` (`Lookup failed: ${fb.error.message}`); `student/profile/route.ts:83` (PG message in `details`); `landlord/properties/[propertyId]/submit/route.ts:54`; `cron/risk-scan/route.ts:23` | No (pre-existing; `student/bookings` last touched by `1e97c6e`, before the API programme). |

#### P3 — Low

| ID | Finding | Evidence | Introduced by programme? |
|---|---|---|---|
| P3-1 | **2 v1 routes have no rate limit.** `me/route.ts` and `me/permissions/route.ts` are authenticated GETs with no `enforceRateLimit`. Trivial identity reads; low abuse value. | `src/app/api/v1/me/route.ts`, `src/app/api/v1/me/permissions/route.ts` | No (pre-existing; `me/route.ts` was the API-1B pilot and the pilot report explicitly notes no rate-limit on this minimal route). |
| P3-2 | **3 authorization helpers defined but never called.** `requireRole`, `requirePropertyOwnership`, `requireMfa` have 0 route call sites. Dead code or future-use surface. | grep across `src/app/api` | No (pre-existing). Note: Batch 3's `assertCanManageTargetUser` uses `has_role()` directly, not `requireRole` — correct, since `requireRole` throws rather than returns a boolean. |
| P3-3 | **Paystack webhook parses JSON without a Zod schema.** The webhook reads raw body, verifies HMAC, then `JSON.parse`s without schema validation. Mitigated by HMAC signature gate + server-side `verifyTransaction`. | `src/app/api/webhooks/paystack/route.ts:67` | No (pre-existing). |
| P3-4 | **`sanitizeError` is not wired into the default error handler.** `withErrorHandling`'s catch-all returns a hard-coded generic string (safe), but routes that bypass it or interpolate `error.message` (P2-3) do not benefit from the sanitizer. | `src/lib/api/response.ts`, `src/lib/utils/error-sanitize.ts` | No (pre-existing). |

#### Informational

| ID | Finding |
|---|---|
| I-1 | No `console.log` in route files; 3 `console.error` calls all reviewed safe (no tokens, no PII, no request bodies; the notification-worker one uses `sanitizeError` and redacts JWT/Bearer). |
| I-2 | All 9 cron routes check `CRON_SECRET` or an authorization header. The webhook verifies HMAC-SHA512 timing-safe. The internal worker checks `x-worker-secret`. |
| I-3 | No live secret *values* (Supabase secret, Cloudinary secret, Paystack key, GitHub PAT, Upstash token) appear in any tracked file. Two pre-existing secret-adjacent patterns (an `sb_secret_` *prefix* in an `error-sanitize.ts` comment; a historical TEST DB password in `scripts/audit/` for a different retired project) are documented in `API_1C_SECURITY_RISK_ASSESSMENT.md` §7 and are not live secrets. |
| I-4 | The 38 `serviceClient` importers all fall within the Batch 2 allowlist (11 system + 14 admin + 13 explicit non-admin). The allowlist test enforces this going forward. |
| I-5 | Mode-only working-tree drift (873 files, `100644 → 100755`) is pre-existing and unrelated to the programme; left untouched per audit directive. |

### 6.4 RLS reliance and application-level backstops

The codebase is **PBAC-first** (107 routes) with resource-specific ABAC where needed (13 `requirePropertyManagement` + 5 `requireActiveAssignment`). No financial/booking/ownership mutation route relies *solely* on RLS — all have a `require*` check. The DB is correctly the final boundary. The one place where an application-level backstop was added (Batch 3 root_admin target protection) is sound. The one place where an application-level backstop was *claimed* but is dead code (Batch 3 support-ticket scoping) is the P2-1 defect.

### 6.5 Service-role client usage

38 routes import `serviceClient`. Of these, 11 are system processes (cron/internal/webhook) where service-role is mandatory; 14 are admin routes gated by `requirePermission` before the service-role call; 13 are explicit non-admin allowlist entries with documented reasons. The Batch 2 allowlist test is the durable control. No out-of-allowlist service-role use was found.

### 6.6 Payment and financial workflow boundaries

All 30 financial routes (finance/payment/payout/refund/ledger/commission/reconciliation/transaction) were audited:
- Admin financial routes: `requirePermission("finance.*")` + service-role (expected for cross-tenant admin). ✓
- Landlord/referrer/agent financial routes: `requirePermission` + `createTypedClient` (RLS-scoped). ✓
- Student payment initiation: `requirePermission("student.bookings.create")` + service-role (needed for `record_payment_failure` RPC, which is service_role-only). ✓
- Cron financial routes: cron-secret gated, no permission check (correct). ✓
- **2 student routes lack an explicit permission** (P2-2) but are RLS-scoped to `requester_id = self`.

No fee, payout, refund, or ledger *behaviour* was changed by any programme batch. The kobo-integer money contract is preserved everywhere.

### 6.7 Cron, webhook, and internal-worker protection

- **Cron (9):** all check `CRON_SECRET` or an authorization header. ✓
- **Webhook (1, Paystack):** HMAC-SHA512 signature verification (timing-safe), rejects on missing/invalid signature (returns 200 to suppress retries), re-verifies the transaction server-side. ✓
- **Internal worker (1):** `x-worker-secret` header (env `WORKER_SECRET`, dev fallback `SUPABASE_SECRET_KEY`). ✓

### 6.8 Error information leakage

The default error envelope (`{ error: { code, message, correlationId, details? } }`) does not leak stack traces, hints, or internal codes. The catch-all in `withErrorHandling` returns a generic `internal_error`. The 4 routes in P2-3 bypass this by interpolating `error.message` directly — a pre-existing pattern worth a separate remediation pass. The `error-sanitize.ts` utility exists but is not wired into the default handler (P3-4).

---

## 7. Test results and skipped tests

### 7.1 Tests actually executed (audit + remediation, sandbox-safe)

| Gate | Command | Result |
|---|---|---|
| Full unit suite (audit baseline) | `bun run test:unit` (`vitest run`) | **244 passed, 33 skipped, 0 failed** (12 test files passed, 1 skipped). Matches the programme's reported count exactly. |
| Full unit suite (post-remediation) | `bun run test:unit` (`vitest run`) | **246 passed, 33 skipped, 0 failed** (12 test files passed, 1 skipped). +2 net: 2 unreachable assigned-only tests removed, 4 real-contract tests added. |
| Targeted support-ticket tests (post-remediation) | `vitest run src/__tests__/app/api/batch3-security-hardening.test.ts` | **20 passed, 0 failed** (was 18; the 6 unreachable support-ticket tests were replaced by 8 real-contract tests). |
| TypeScript typecheck | `bun run typecheck` (`tsc --noEmit`) | **0 errors** |
| ESLint | `bun run lint` (`eslint .`) | **0 errors** |
| Whitespace/conflict check | `git diff --check` | **clean** (rc=0) |
| Secret scan | grep for `sk_live_`/`sb_secret_`/JWT/etc. in tracked files | **clean** (only the `error-sanitize.ts` *prefix pattern* comment; no live values; `.env.local` gitignored; only `.env.example` tracked) |

Per-file unit results (all green, post-remediation): `rate-limit.test.ts` (8), `authorization.test.ts` (44), `public/rate-limit.test.ts` (21), `batch3-security-hardening.test.ts` (20), `student/bookings/route.test.ts` (9), `pilot-routes.test.ts` (14), `batch2-service-role.test.ts` (14), `response.test.ts` (21), `validation.test.ts` (28), `paystack/server.test.ts` (42), `errors.test.ts` (22), `service-role-allowlist.test.ts` (3). Skipped: `integration/blocked.test.ts` (33).

### 7.2 Tests skipped due to missing live-environment prerequisites

- **33 integration stubs** in `src/__tests__/integration/blocked.test.ts` — intentionally `.skip`; require a live TEST Supabase + Paystack `sk_test_*` + Upstash env. Documented in `API_PHASE_1A_KNOWN_GAPS.md`.
- **24 HTTP integration suites** in `scripts/tests/*.test.ts` — not run; require a live Next.js server + TEST env. Per the programme safety rule, not executed (would create real bookings/payments).
- **Playwright e2e** — `test:e2e` script exists but no specs are implemented (GAP-D1).
- **Live rate-limit ceilings** — the unit tests verify tier wiring and fail-open/fail-closed branches with the backend unavailable. The actual 10/min and 120/min ceilings require a live Upstash instance (`scripts/tests/rate-limit.test.ts`), not run.

### 7.3 Batch 3 support-ticket tests (post-remediation)

The original 6 `batch3-security-hardening.test.ts` tests that asserted the unreachable assigned-only filter behaviour have been **removed**. The remediation replaced them with 8 real-contract tests that assert the actual reachable behaviour: authorized reader reaches the queue/detail with no scope filter (RLS scopes rows), unauthorized caller is rejected by `requirePermission` (403) before any DB work, the `unassigned_only` filter is meaningful for every authorized caller, and an absent ticket maps to 404. The tests now accurately represent reachable application behaviour.

### 7.4 Important limitation

Local tests passing is **necessary but not sufficient** for production readiness. The 33 skipped integration stubs, the 24 unrun HTTP suites, and the GAP-F3 booking-RPC blocker mean that **no live end-to-end booking/payment/refund/payout flow has been verified by this programme**. Production readiness requires a separately-authorized live TEST execution once GAP-F3 is resolved.

---

## 8. Outstanding risks and exceptions

1. **~~P2-1 (Batch 3 defect)~~: support-ticket defense-in-depth was dead code.** **REMEDIATED** — dead branches removed, routes now RLS-only (verified correct), tests rewritten to assert the real contract, doc over-claim corrected. No longer an open risk.
2. **GAP-F3 (pre-existing, critical):** `create_booking` RPC returns 500, blocking all live booking/payment/ledger integration. Not an API-programme responsibility, but it is the single largest test-coverage gap. Requires a separately-authorized live reproduction to capture the real `rpc_error_code`.
3. **P2-2 (pre-existing):** 2 student financial routes lack explicit `requirePermission`. RLS-scoped, but inconsistent with PBAC-first norm.
4. **P2-3 (pre-existing):** raw `error.message` leaked in 4 routes. Information disclosure (Postgres error text).
5. **P3-1 (pre-existing):** `me/*` routes have no rate limit. Low abuse value.
6. **P3-2 (pre-existing):** 3 authorization helpers defined but unused. Dead surface.
7. **P3-3 (pre-existing):** Paystack webhook lacks Zod schema validation of the parsed payload (mitigated by HMAC + re-verify).
8. **P3-4 (pre-existing):** `sanitizeError` not wired into the default error handler.
9. **Notification mocks absent** (API-1A partial gap): email/SMS/push paths only tested live.
10. **Fixture roles incomplete** (API-1A partial gap): support/verification/referrer/risk/manager lack dedicated factories.
11. **`database.types.ts` is hand-edited, not regenerated** — a full `supabase gen types` run against TEST remains a recommended follow-up.
12. **Live rate-limit ceilings unverified** — fail-open/fail-closed branches are unit-tested, but the actual 10/min and 120/min limits need a live Upstash run.
13. **~~D-1 (documentation defect)~~: the programme status doc and Batch 3 report stated Batch 3 was "pending commit/push" when it was committed (`ba5c331`) and pushed.** **REMEDIATED** — all stale publication-status text corrected in the Batch 3 report, the security assessment, and the programme status doc. No longer an open risk.

---

## 9. Deferred database work

### 9.1 `student/account/deletion-request` schema gap — **CONFIRMED**

**Missing objects (verified by grep across `supabase/migrations/` and `src/lib/supabase/database.types.ts`):**
- `public.account_deletion_requests` table — **absent**. The only `account_deletion` mention in migrations is the audit-log enum value `user.account_deletion_requested` (migrations 0019, 0077) — an event type, not a table.
- `request_account_deletion(uuid, text)` RPC — **absent**.
- `cancel_account_deletion(uuid)` RPC — **absent**.

The route (`src/app/api/v1/student/account/deletion-request/route.ts`) references all three via `serviceClient() as any`, so it **cannot function** regardless of which client it uses. The route is currently a 500-on-invoke dead endpoint. This is a schema gap, not a service-role authorization issue.

**Separate authorization required before the feature can be completed:** creating the table + RPCs + self-scoped RLS policy + admin-read RLS policy + grants + audit-log writes is a migration, which is outside the programme's "no database changes" boundary. The Batch 3 implementation report §6 contains a complete DB-change proposal (table DDL with idempotency partial index, self-scoped `SELECT`/`INSERT` policies, lifecycle status machine, `request_account_deletion`/`cancel_account_deletion` SECURITY DEFINER RPCs with audit logging, admin-read policy, migration file `01XX_account_deletion_requests.sql`, and 8 regression test cases). The proposal is sound and ready for separate authorization.

### 9.2 Other API findings requiring database-level remediation

| Finding | DB-level remediation needed |
|---|---|
| `public/pricing` still uses `serviceClient` to read config via `get_active_config_value` (migration 0059 grants EXECUTE to `authenticated` only) | An anon-read RLS policy on the config tables (or an anon-executable variant of the RPC) would let the route drop service-role. Migration required. |
| Batch 3 support-ticket dead code (P2-1), option (b) remediation | Re-introducing a genuine `support_staff` role (seed + `support.tickets.read` grant) would let the full-queue branches be gated on `has_role("support_admin"|"support_supervisor")`. Migration + seed required. |
| `student/avatar` kept on service-role (Batch 2 deferral) | A storage-policy fix to permit cookie-session multipart uploads would let the route drop service-role. Storage policy change required. |
| `database.types.ts` is hand-edited | A `supabase gen types` regeneration against TEST would replace the hand-edits with authoritative types. Read-only operation, but requires live DB access. |

None of these were implemented in this audit (correctly — all are out of the no-DB-changes boundary).

---

## 10. Production-readiness assessment

**The API programme is NOT production-ready on its own.** It is a security-hardening and foundation milestone that materially improves the codebase, but production go-live is gated on the following, none of which this programme closed:

1. **GAP-F3 resolution** — the `create_booking` RPC 500 blocks every live booking/payment/refund/payout flow. No production launch is safe until this is root-caused and fixed (separately authorized live reproduction + booking-logic fix).
2. **Live integration execution** — the 33 skipped unit stubs and 24 unrun HTTP suites must be executed against a live TEST env to validate end-to-end financial workflows. The programme's safety rule correctly forbade this; it remains a prerequisite for go-live.
3. **P2-1 remediation** — the Batch 3 support-ticket dead-code defect must be fixed or honestly re-classified as "RLS-only (verified correct)" so the security posture is not over-claimed.
4. **P2-2 / P2-3 hardening pass** — the 2 student financial routes without explicit permissions and the 4 `error.message` leaks should be closed before handling real customer money.
5. **Deferred account-deletion schema** — the GDPR/PII deletion feature is non-functional; if it is in scope for go-live, the DB migration must be authorized and applied.
6. **Operator go-live authorization** — separate from this audit.

**What the programme DID make production-safer (already delivered):**
- Anonymous scraping surface closed (8 public routes rate-limited).
- Service-role attack surface narrowed (12 swaps + CI allowlist test).
- Root_admin privilege-escalation via user-status closed.
- Expensive-read compute abuse throttled (5 aggregate routes at 10/min).
- Public pricing un-throttled for legitimate multi-property browsing (120/min).
- Test foundation, kobo/HMAC/correlation-ID contracts, and mocked-authz regression net established.

**Production-readiness verdict: NOT READY.** The programme is a necessary precondition, not a sufficient one.

---

## 11. Recommended next programme phase

In priority order:

1. **GAP-F3 live reproduction + booking-logic fix** (separately authorized). Unblocks 9 integration suites and the Paystack e2e. This is the single highest-value next step.
2. **P2-1 remediation** (small, code-only): remove the dead `checkPermission` branches in the support routes, correct the Batch 3 report, and either drop the 6 affected mocked tests or re-mock them against the real `requirePermission` path. Alternatively, authorize the `support_staff` role migration (option b).
3. **P2-2 + P2-3 hardening pass**: add explicit `requirePermission` to the 2 student financial routes; wire `sanitizeError` into the default `withErrorHandling` catch-all and remove the 4 `error.message` interpolations.
4. **Deferred account-deletion DB migration** (separately authorized): apply the Batch 3 §6 proposal, regenerate types, swap the route to `createTypedClient`, add the 8 regression tests.
5. **API-1B handler expansion** (separately authorized): roll `apiHandler` to the remaining ~177 eligible routes, route-by-route, with the pilot's regression-test pattern.
6. **Live integration execution** (separately authorized, post-GAP-F3): run the 24 HTTP suites + 33 stubs against TEST; close the notification-mock gap by adding email/SMS/push unit mocks.
7. **`database.types.ts` regeneration** against TEST (read-only) to replace the hand-edits.
8. **Fixture-role completeness**: add dedicated factories for support/verification/referrer/risk/manager.

---

## 12. Formal acceptance decision

| Stage | Decision | Rationale |
|---|---|---|
| **API-1A** (test foundation) | **ACCEPTED** | 9/11 criteria fully met; 2 partial gaps (fixture roles, notification mocks) are documented and non-blocking. Foundation is genuine and verified. |
| **API-1B** (handler pilot) | **ACCEPTED** | Thin orchestrator, no auth/contract/business-behaviour regression, 14 pilot tests pass, expansion correctly not authorized. |
| **API-1C Batch 1** (public rate limits) | **ACCEPTED** | 8 public routes rate-limited, IP extraction centralized, security-critical `rate-limit.ts` untouched, 21 regression tests. |
| **API-1C Batch 2** (service-role reductions) | **ACCEPTED** | 12 swaps + 1 authz fix + CI allowlist test; type-drift corrected; legitimate service-role uses preserved with documentation. |
| **API-1C Batch 3** (authorization backstops + rate-limit tiers) | **ACCEPTED** (post-remediation) | Privilege-escalation backstop and rate-limit tiers are sound. The P2-1 support-ticket dead-code defect was remediated (dead branches removed, routes now RLS-only, tests rewritten to assert the real contract, 20 Batch 3 tests green) and the D-1 stale publication text was corrected in commit `fix(api): resolve final acceptance findings`. No conditions remain within the programme's no-DB-changes scope. |
| **API programme (overall)** | **ACCEPTED** | The programme delivered real security hardening and a credible test foundation. Both in-scope acceptance conditions (P2-1, D-1) are closed. Remaining items are **separate authorizations**, not programme conditions: the deferred account-deletion schema (DB migration), GAP-F3 root-cause reproduction + booking-logic fix, live integration execution, API-1B handler expansion, and operator go-live authorization. Production readiness is NOT declared. |

**Overall: ACCEPTED.** With the P2-1 and D-1 conditions remediated, the programme is accepted as a security-hardening and foundation milestone. It is **not** declared production-ready. Local tests passing was treated as necessary but not sufficient, per the audit directive; production readiness remains gated on GAP-F3, live integration validation, the deferred account-deletion schema, and explicit operator go-live authorization.

---

## 13. GAP-F3 FINAL closure addendum (2026-11-30)

The GAP-F3 items listed above as "separate authorizations" — root-cause reproduction + booking-logic fix, and live integration execution — were subsequently authorized and completed. Full detail in `docs/api/GAP_F3_FINAL_ACCEPTANCE.md`. Summary:

- **KYC-to-booking workflow:** the verified synthetic student (`api.booking.student@test.netlodge`) successfully created a real booking (`4aec0af4-…`, `pending_payment`, cost 717750 NGN kobo) via the genuine authenticated HTTP route. Persisted booking + cost breakdown independently verified; no premature ledger/payment/payout; idempotency replay + conflict verified.
- **Approval-audit defect (was a silent audit-loss):** root-caused to a `log_audit_event` overload ambiguity (PGRST203) swallowed by the approve/reject/request-correction routes. Remediated by migration `0114` (drop stale 6-arg overload) + route error-check (defense in depth). Independently verified: the approve route now writes the `verification.approved` audit row; the admin suite asserts it.
- **Booking-audit regression:** migrations 0094/0096/0098 had accidentally dropped the `hold.created` audit INSERT from `create_booking`. Restored by migration `0115`.
- **Booking POST response defect:** `unit`/`cost` returned null (PostgREST object-vs-array collapse). Fixed.
- **Stale integration tests updated:** admin test now exercises the `pending → under_review → approved` workflow + audit assertion; booking test now selects a valid seed property + verifies its students (KYC gate).
- **Live integration results:** verification 21/0, admin 20/0, booking 44/0, student 17/0; phase14 16/3 (notification-domain, non-blocking). 118 live HTTP assertions.
- **Migrations applied to TEST only:** `0114`, `0115` (both new, version-controlled, no historical rewrite; recorded in `supabase_migrations.schema_migrations`).

**API-1 decision: READY FOR API-2.** No unresolved critical/high API-1 security or functional blocker remains in the KYC-to-booking path. Remaining deferred items (non-blocking, separate authorizations): `verification.review_started` enum, Phase14 notification-count failures, financial-integrity/finding-fee suites, `database.types.ts` regeneration, account-deletion schema, API-1B handler expansion, fixture-role factories, operator go-live. **Production readiness is NOT declared.**

---

*End of final acceptance report. The original audit was read-only; the subsequent remediation (P2-1 + D-1) was authorized by the operator and applied in commit `fix(api): resolve final acceptance findings`, pushed to `feature/api-programme-1a-1b-1c`. GAP-F3 FINAL (2026-11-30) closed the KYC-to-booking workflow, remediated the approval-audit + booking-audit defects (migrations 0114 + 0115, applied to TEST only), fixed the booking POST response, updated stale integration tests, and declared API-1 READY FOR API-2. No RLS policy, role, grant, environment variable, or credential was weakened. No merge into `main` and no deployment was performed. Production readiness is not declared.*
