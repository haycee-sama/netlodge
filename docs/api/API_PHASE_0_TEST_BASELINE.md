# API_PHASE_0_TEST_BASELINE

**Phase:** API-0
**Date:** 2026-11-26

## Executive summary

**Current state: zero automated tests.** Despite Vitest 5.1.0 and Playwright 1.64.1 being configured in `package.json`, there are **0 unit test files (`*.test.ts/tsx`) and 0 e2e test files (`*.spec.ts`)** in the repository. The entire API surface — 191 route handlers, 11 authorization helpers, 109 database RPCs — has no automated test coverage. This is the single biggest risk for the API programme: any refactor, hardening, or bug fix has no safety net.

This document establishes the baseline (0 tests), defines the target test strategy, and specifies the minimum test set required before API-1 changes begin.

## 1. Current test infrastructure

| Component | Status | Evidence |
|---|---|---|
| Vitest | Configured, not used | `package.json` `test:unit` script; no `vitest.config.ts` found |
| Playwright | Configured, not used | `package.json` `test:e2e` script; no `playwright.config.ts` found |
| @testing-library | Installed, not used | `package.json` devDependency |
| jsdom | Installed, not used | `package.json` devDependency |
| Test files | **0** | `find src -name '*.test.*'` → 0 results |
| E2E specs | **0** | `find . -name '*.spec.ts'` → 0 results |
| `__tests__/` dirs | **0** | `find src -type d -name '__tests__'` → 0 results |

## 2. Test execution results (API-0)

No tests were executed because no tests exist. This is itself the finding.

```
$ bun run test:unit
# (Vitest would run, but finds no test files → exits 0 with "no tests found")
$ bun run test:e2e
# (Playwright would run, but finds no specs → exits 0 with "no tests found")
```

**Recommendation:** Configure Vitest and Playwright to fail (non-zero exit) when no tests are found, to prevent a false sense of security in CI.

## 3. Target test strategy

### Test pyramid
```
        /\
       /e2e\          — 10-15 critical user flows (Playwright)
      /------\
     /integration\    — per-route handler tests with real DB (Vitest)
    /------------\
   /    unit      \   — pure function tests (auth helpers, validators, utils)
  /----------------\
```

### Unit tests (Vitest)
- **Scope:** Pure functions with no DB/network dependency.
- **Targets:** `src/lib/api/validation.ts` (Zod schemas, kobo/naira converters), `src/lib/api/errors.ts` (error code mapping), `src/lib/api/response.ts` (response shape), utility functions.
- **Authorization helpers** (`src/lib/auth/authorization.ts`) need a DB mock — test with a mocked Supabase client.
- **Speed:** < 5 seconds total.

### Integration tests (Vitest)
- **Scope:** Route handlers with a real (TEST) database.
- **Setup:** Use the TEST Supabase project (read-only where possible; for mutation tests, use a transaction that rolls back). Alternatively, spin up a local Postgres with the migration chain applied.
- **Per route:** test (a) happy path, (b) unauthenticated → 401, (c) unauthorized → 403, (d) wrong tenant → 404, (e) validation failure → 400, (f) rate limit → 429.
- **Speed:** < 60 seconds total (parallelized).

### E2E tests (Playwright)
- **Scope:** Critical user flows across the full stack (browser → API → DB).
- **Targets:** student booking flow, landlord property publishing, admin refund approval, Paystack webhook → booking confirmation, verification case approval.
- **Speed:** < 5 minutes total.

## 4. Minimum test set for API-1 (critical paths)

Before any API-1 refactoring (`apiHandler` migration), the following tests MUST exist:

### 4.1 Authorization helper tests (11 helpers)
```
src/lib/auth/__tests__/authorization.test.ts
  - requireAuth: returns user when authenticated, throws 401 when not
  - requireAccountActive: returns user when active, throws 403 when suspended
  - requirePermission: returns user when permission held, throws 403 when not
  - requirePermissionAnyOf: returns user when any held, throws 403 when none
  - requirePropertyOwnership: returns user when owner, throws 404 when not (concealment)
  - requirePropertyManagement: returns user when owner/agent, throws 404 when not
  - requireActiveAssignment: returns user when assigned, throws 403 when not; scope hierarchy
  - requireRole: returns user when role held, throws 403 when not
  - requireMfa: returns user when MFA enrolled, throws 403 when not
  - requireMfaForRootAdminTarget: enforces MFA only for root_admin
  - authErrorResponse: maps AuthError status to correct HTTP response
```

### 4.2 Critical route tests (5 routes)
```
src/app/api/v1/student/bookings/__tests__/route.test.ts
  - POST create_booking: happy path, idempotency, invalid unit, past date, unauth, wrong tenant
  - GET list: pagination, status filter, RLS scoping

src/app/api/webhooks/paystack/__tests__/route.test.ts
  - POST: valid signature + charge.success → booking confirmed
  - POST: invalid signature → ignored (200)
  - POST: duplicate event → idempotent (not re-processed)
  - POST: charge.failed → record_payment_failure
  - POST: amount mismatch → rejected by process_verified_payment

src/app/api/v1/admin/finance/refunds/[id]/approve/__tests__/route.test.ts
  - POST: approver approves own request → 403 (separation of duties)
  - POST: different approver → 200, refund approved, ledger entry created
  - POST: non-finance-admin → 403
  - POST: already-processed refund → 409

src/app/api/v1/admin/users/[id]/roles/__tests__/route.test.ts
  - POST: assign role, root_admin requires MFA
  - POST: non-super-admin → 403
  - DELETE: revoke role, audit logged

src/app/api/v1/me/__tests__/route.test.ts
  - GET: returns own profile + status
  - GET: unauthenticated → 401
  - GET: suspended → 403
```

### 4.3 Authorization denial tests (cross-cutting)
```
src/app/api/__tests__/authz.test.ts
  - For each auth mode: unauthenticated → 401 with code "unauthenticated"
  - Suspended account → 403 with code "account_suspended"
  - Missing permission → 403 with code "missing_permission"
  - Wrong tenant (ownership) → 404 with code "not_found" (concealment)
  - No active assignment → 403 with code "no_active_assignment"
  - Response shape: { error: { code, message, correlationId } }
```

## 5. Test environment

### Database
- **Preferred:** Local Postgres with the migration chain applied (via `scripts/install/fresh_install.sh`). Isolated, fast, no TEST environment impact.
- **Fallback:** TEST Supabase project (read-only for integration tests; transaction-rollback for mutation tests).
- **Never:** PROD.

### Fixtures
- Seed users per role: student, landlord, agent, verification_officer, support_staff, finance_admin, super_admin, root_admin (with MFA).
- Seed a property with units, a booking, a payment attempt, a verification case.
- Fixtures live in `src/__tests__/fixtures/` and are applied in a transaction that rolls back.

### Mocking
- **Supabase client:** mock for unit tests (no DB). Use `vi.mock('@/lib/supabase/server')`.
- **Paystack:** mock `verifyTransaction` + `verifyWebhookSignature` for webhook tests.
- **Upstash Redis:** mock for rate-limit tests (or use a local Redis instance).

## 6. Coverage targets

| Phase | Route coverage | Auth helper coverage | E2E flow coverage |
|---|---|---|---|
| API-0 (baseline) | 0% | 0% | 0% |
| API-1 (end) | 20% (38 routes) | 100% (11 helpers) | 3 flows |
| API-2 (end) | 50% (96 routes) | 100% | 5 flows |
| API-3 (end) | 70% (134 routes) | 100% | 10 flows |
| API-4 (end) | 90% (172 routes) | 100% | 15 flows |

Coverage measured by Vitest's `--coverage` (c8/istanbul). Gate: CI fails if coverage drops below the phase target.

## 7. CI integration

### GitHub Actions workflow (proposed)
```yaml
name: api-tests
on: [push, pull_request]
jobs:
  unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v1
      - run: bun install
      - run: bun run test:unit --coverage
      - run: bun run typecheck
      - run: bun run lint
  integration:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env: { POSTGRES_PASSWORD: test }
        ports: ['5432:5432']
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v1
      - run: bun install
      - run: bash scripts/install/fresh_install.sh "$DATABASE_URL"  # apply migrations
      - run: bun run test:unit:integration  # integration tests
```

### Gates
- Unit tests + typecheck + lint must pass on every PR.
- Integration tests must pass on every PR (after API-1 establishes them).
- Coverage must not drop below the phase target.
- **Fail on no-tests-found** (configure Vitest `passWithNoTests: false`).

## 8. Test data hygiene

- **No real user data in tests.** Use generated UUIDs and fake names.
- **No PROD credentials** in test fixtures or CI.
- **TEST environment:** if used for integration tests, never mutate persistent state (use transaction rollback).
- **Secrets:** Paystack test keys, Supabase TEST URL — in CI secrets, never committed.

## 9. What this baseline does NOT cover

- **Frontend component tests:** out of scope for the API programme (frontend team owns these).
- **Database RPC unit tests:** the RPCs are SQL functions; they're tested via integration tests that call them through the API. Dedicated SQL-level tests (pgTAP) are a future consideration.
- **Load testing:** out of scope for API-0/API-1. Consider k6 or Artillery in a later phase.
- **Security scanning:** SAST/DAST tools (Semgrep, OWASP ZAP) are a separate concern; recommend adding to CI but not part of the test baseline.

## 10. Risks of proceeding without tests

| Risk | Impact |
|---|---|
| `apiHandler` migration breaks authz silently | HIGH — security regression |
| Validation changes reject valid requests | MEDIUM — availability |
| Rate-limit changes block legitimate traffic | MEDIUM — availability |
| Refactors introduce subtle data leaks | HIGH — security |
| No way to verify a "fix" actually fixes | HIGH — reliability |

**Recommendation:** Do NOT begin API-1 implementation until the §4 minimum test set exists. The test baseline IS the first API-1 task.

## 11. Outstanding decisions

1. **Local Postgres vs TEST environment for integration tests?** Local is faster and isolated; TEST is more realistic. Recommend local for CI, TEST for manual integration testing.
2. **pgTAP for RPC tests?** Adds SQL-level test coverage but requires a separate test runner. Recommend deferring to API-2.
3. **Coverage threshold enforcement?** Recommend 20% gate for API-1, rising per phase.
4. **E2E against which environment?** Recommend a dedicated staging environment (not TEST, not PROD).

---

*This baseline establishes the starting point (0 tests) and the minimum required before API-1 changes. No tests were executed in API-0 because none exist.*
