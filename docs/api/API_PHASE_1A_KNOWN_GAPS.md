# API_PHASE_1A_KNOWN_GAPS

**Phase:** API-1A
**Date:** 2026-11-26
**Branch:** `feature/api-1a-test-foundation`

## Executive summary

This document is honest about what API-1A did NOT achieve. No gap is hidden. Gaps are classified as BLOCKED (environment-unavailable, not a code defect), DEFERRED (intentionally out of API-1A scope), or OPEN (requires Chief Engineer decision).

## 1. Correction to API-0 (must be acknowledged)

**API-0 `API_PHASE_0_TEST_BASELINE.md` claimed "0 unit test files." This was incorrect.**

The repository contains **24 existing HTTP integration test files** in `scripts/tests/*.test.ts`:
- `http-booking-api.test.ts`, `http-payment-api.test.ts`, `http-finance-api.test.ts`, `http-financial-integrity.test.ts`, `http-finding-fee-logic.test.ts`, `http-role-mgmt.test.ts`, `http-verification-api.test.ts`, `http-admin-api.test.ts`, `http-agent-api.test.ts`, `http-landlord-api.test.ts`, `http-student-api.test.ts`, `http-public-discovery.test.ts`, `http-landlord-images.test.ts`, `http-unit-images.test.ts`, `http-phase9/10/11/12/13/14/91.test.ts`, `rate-limit.test.ts`, `favourites-concurrency.test.ts`, `e2e-paystack-real.test.ts`.

These use a custom `npx tsx` + `check(label, cond)` framework, run via 22 `scripts/tests/run-*.sh` shell scripts against a live Next.js dev server + real TEST Supabase. API-0's `find src -name '*.test.ts'` missed them because they live in `scripts/tests/`, not `src/`.

**Action for Chief Engineer:** the API-0 `TEST_BASELINE.md` should be amended to reflect this. API-1A did not modify these files; it added the missing Vitest layer on top.

## 2. BLOCKED gaps (environment-unavailable)

### GAP-B1: Live integration tests cannot run in this sandbox
**Cause:** `.env.local` is absent. The 24 existing `scripts/tests/*.test.ts` + 22 runners require:
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (TEST Supabase)
- `PAYSTACK_SECRET_KEY` (`sk_test_*`)
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- A running `next dev -p 3001` server

**Impact:** 0 of the 24 existing integration tests executed in this sandbox. They are presumed-passing (they exist, are well-structured) but unverified here.
**Resolution:** Provision a TEST Supabase project + Paystack TEST keys + Upstash Redis, populate `.env.local` (gitignored), run `bash scripts/tests/run-*.sh`. Do NOT point at PROD.

### GAP-B2: 33 BLOCKED integration stubs (directive §5–§6 scenarios)
**Cause:** Same as GAP-B1 — the stubs in `src/__tests__/integration/blocked.test.ts` document the directive's required scenarios (IDOR, booking transitions, webhook atomicity, separation of duties, MFA enforcement, rate-limit success paths) but cannot execute without a live env.
**Impact:** The directive's §5–§6 scenarios are documented but not executed. They are `it.skip` with explicit BLOCKED reasons.
**Resolution:** When a live env is available, un-skip the relevant stubs + implement them as Vitest integration tests (or rely on the existing `scripts/tests/` coverage where it overlaps).

### GAP-B3: Paystack network functions untested at unit level
**Cause:** `initializeTransaction`, `verifyTransaction`, `refundTransaction`, `listBanks`, `createTransferRecipient`, `initiateTransfer`, `resolveBankAccount` make real HTTP calls to Paystack. They are not unit-tested (would require HTTP mocking).
**Impact:** `lib/paystack/server.ts` is 36.36% line-covered. The pure functions (`verifyWebhookSignature`, `namesMatch`, `classifyPaymentMethod`, `calculatePaystackFee`) are 100% covered.
**Resolution:** Either (a) add `msw` or `nock` HTTP mocking for the network fns, or (b) rely on the existing `scripts/tests/e2e-paystack-real.test.ts` + `http-payment-api.test.ts` live coverage. Recommend (b) for API-1A; (a) for API-1B if the network fns grow complex.

### GAP-B4: Rate-limit success/deny paths untested at unit level
**Cause:** `enforceRateLimit`'s success path calls `limiter.limit(key)` which needs a live Upstash Redis. The fail-closed (mutation → 503) + fail-open (read → null) paths ARE unit-tested (no env vars → null limiter).
**Impact:** `lib/api/rate-limit.ts` is 54.54% line-covered. The 429-with-Retry-After path is untested at unit level.
**Resolution:** Either (a) mock `@upstash/ratelimit` + `@upstash/redis` to simulate `limit()` returning `{success:false, reset}`, or (b) rely on the existing `scripts/tests/rate-limit.test.ts` live coverage. Recommend (a) for API-1B (the 429 path is security-relevant).

### GAP-B5: Route handlers have 0 direct automated tests
**Cause:** Directive §1 prohibits the `apiHandler` rollout + endpoint redesign in API-1A. Route handlers are thin wrappers; direct route tests need a live Next.js server (BLOCKED).
**Impact:** 0 of 191 route handlers have direct Vitest tests in this sandbox. They are covered indirectly via the tested lib layer (all routes import the unit-tested helpers).
**Resolution:** API-1B (after Chief Engineer approval) should add route-handler integration tests via `vi.mock` of the Supabase client + direct invocation of the exported `GET`/`POST`/etc. functions, OR via a live-env integration suite.

## 3. DEFERRED gaps (intentionally out of API-1A scope)

### GAP-D1: Playwright e2e tests not implemented
**Cause:** `package.json` has `test:e2e` (playwright) but no `playwright.config.ts` + no `*.spec.ts` files exist. API-1A focused on the Vitest unit layer.
**Impact:** 0 e2e tests. The directive's "end-to-end tests for critical user journeys" category is empty.
**Resolution:** API-1B (Chief Engineer decision) should add `playwright.config.ts` + 3 critical-flow specs: (1) student booking → payment → confirmation, (2) Paystack webhook → booking confirmed, (3) admin refund approval with separation-of-duties.

### GAP-D2: CI workflow not added
**Cause:** API-1A focused on local-runnable tests. A CI workflow (`.github/workflows/api-tests.yml`) is proposed in `TEST_ENVIRONMENT.md` but not implemented.
**Impact:** Tests run only locally, not on every PR.
**Resolution:** API-1B should add the CI workflow (unit tests on every PR; integration tests on a schedule or pre-merge with secrets).

### GAP-D3: Coverage thresholds not enforced
**Cause:** Directive §7 says "establish initial measurements before proposing thresholds." API-1A measured (63.38% lines, 55.96% branches on 6 modules) but did not set a gate.
**Impact:** A regression that drops coverage would not fail CI.
**Resolution:** Propose 80% lines / 70% branches on the 6 audited modules as the API-1B gate (excluding BLOCKED network paths via `coverage.exclude`). Chief Engineer decision.

### GAP-D4: `requireActiveAssignment` scope-rank sub-branch uncovered
**Cause:** The scope-hierarchy check in `requireActiveAssignment` (lines 226-242) does a `supabase.from("property_agent_assignments").select("scope")...maybeSingle()` query. The mocked client's `from()` chain returns generic data; the scope-rank comparison branch is not exercised.
**Impact:** `authorization.ts` is 86.95% line-covered; the scope-rank denial path is the main uncovered branch.
**Resolution:** Extend the mock to return a `scope` value + add tests for `listing_agent` denied `property_manager` actions. Low effort; defer to API-1B.

### GAP-D5: `requireStorageUploadAuthorization` body uncovered
**Cause:** This helper is not directly unit-tested (it's tested only via the contract-invariant signature check).
**Impact:** The bucket-specific upload-authorization logic is untested.
**Resolution:** Add a dedicated test in API-1B.

## 4. OPEN decisions (require Chief Engineer approval)

### GAP-O1: Should the existing 24 `scripts/tests/*.test.ts` be migrated to Vitest?
The existing tests use a custom `check()` framework, not Vitest. They work but don't integrate with Vitest coverage reporting or watch mode.
**Options:** (a) Keep as-is (working, comprehensive); (b) Migrate to Vitest integration tests (uniform framework, better coverage integration); (c) Hybrid — keep existing, add new scenarios in Vitest.
**Recommendation:** (c) Hybrid. Don't rewrite working tests; add new Vitest integration tests for new scenarios.

### GAP-O2: CI integration-test strategy
Should CI provision (a) a local Postgres + supabase-style seed in a service container, or (b) a dedicated CI TEST Supabase project with secrets?
**Recommendation:** (a) Local Postgres for isolation + speed; (b) only if local Postgres can't reproduce Supabase-specific features (RLS, Auth, Storage).

### GAP-O3: HTTP mocking library for Paystack/Upstash network fns
Should API-1B add `msw`/`nock` to unit-test the network functions, or rely on live integration coverage?
**Recommendation:** Add `msw` for the Paystack network fns (they're security-critical: `verifyTransaction` is the re-verification gate). Upstash can stay live-covered.

### GAP-O4: Coverage threshold value
What lines/branches threshold should gate API-1B? (See GAP-D3.)
**Recommendation:** 80% lines / 70% branches on the 6 audited modules, excluding BLOCKED network paths.

### GAP-O5: Playwright e2e scope
Which 3 critical flows should API-1B's Playwright specs cover? (See GAP-D1.)
**Recommendation:** (1) Student booking → Paystack → webhook confirmation; (2) Landlord property publish → verification → visible in marketplace; (3) Admin refund approval with separation-of-duties denial.

## 5. What is NOT a gap (positive findings)

- ✅ The sandbox-safe unit layer runs with zero external deps — reproducible on any clean checkout.
- ✅ All 11 authorization helpers have mocked unit tests covering happy + denial paths.
- ✅ The kobo money rule, error contract, response envelope, 404-concealment, and HMAC verification are pinned by tests.
- ✅ Typecheck, lint, and production build all pass clean.
- ✅ No source code was modified to make tests pass (tests assert existing behaviour).
- ✅ No secrets, no `.env.local`, no PROD access, no destructive operations.
- ✅ The existing 24 integration tests are preserved untouched.
- ✅ The 33 BLOCKED stubs explicitly document what's NOT tested — nothing is hidden.

## 6. Risk assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| A refactor in API-1B breaks authz silently | MEDIUM | HIGH | The 44 mocked authz tests are the safety net; run before every API-1B PR |
| The existing 24 integration tests have rotted (untested in sandbox) | MEDIUM | MEDIUM | Run them against a live env before relying on them; API-1B should verify |
| A Paystack API change breaks `verifyTransaction` | LOW | HIGH | GAP-B3 — add `msw` mocks in API-1B; monitor Paystack changelog |
| A new route forgets `requireAuth` | MEDIUM | HIGH | API-1B `apiHandler` wrapper (post-approval) makes auth mandatory-by-default |
| Coverage regresses unnoticed | MEDIUM | MEDIUM | GAP-D3 — set a coverage gate in API-1B |

---

*This document hides nothing. Every gap is classified + has a resolution path. No gap is marked "done" without verification.*
