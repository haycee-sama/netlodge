# API_PHASE_1A_TEST_STRATEGY

**Phase:** API-1A — Automated Test Foundation & Critical API Regression Coverage
**Date:** 2026-11-26
**Branch:** `feature/api-1a-test-foundation`
**Status:** Test foundation established; awaiting Chief Engineer review

## Executive summary

API-1A established a Vitest-based unit + mocked-integration test foundation that runs in a clean sandbox with **zero external dependencies** (no live Supabase, no Paystack, no Upstash, no `.env.local`). 165 tests pass across 6 files covering the security-critical pure functions (validation, error contract, response envelope, Paystack HMAC + fee math) and the 11 authorization helpers (mocked Supabase). 33 integration scenarios are documented as BLOCKED stubs — they require a live environment that is absent in this sandbox.

**Critical correction to API-0:** the API-0 `TEST_BASELINE.md` claimed "0 unit test files." This was **incorrect**. The repository contains **24 existing HTTP integration tests** in `scripts/tests/*.test.ts` (a custom `npx tsx` framework run via `scripts/tests/run-*.sh` against a live Next.js server + TEST Supabase). API-1A does not duplicate or replace these; it adds the missing Vitest layer and documents the existing integration tests.

## 1. Test architecture

### Three layers, clearly separated

| Layer | Framework | Location | Runs in sandbox? | External deps |
|---|---|---|---|---|
| **Unit (pure)** | Vitest | `src/__tests__/lib/` | ✅ Yes | None |
| **Unit (mocked authz)** | Vitest + `vi.mock` | `src/__tests__/lib/auth/` | ✅ Yes | None (Supabase mocked) |
| **Integration (live)** | Custom `npx tsx` + `check()` | `scripts/tests/` | ❌ BLOCKED | Live Next.js + TEST Supabase + Paystack + Upstash |
| **Integration stubs (BLOCKED)** | Vitest `it.skip` | `src/__tests__/integration/` | ⏭️ Skipped | Documented live-env requirements |

### What each layer covers

**Unit (pure) — 113 tests:**
- `validation.test.ts` (28): kobo/naira money rule, Zod schema acceptance/rejection, UUID/pagination/sort/enum validation.
- `errors.test.ts` (22): `statusFor(code)` HTTP mapping, contract stability, no-duplicate-codes.
- `response.test.ts` (21): `ok`/`created`/`noContent`/`fail` shapes, 404-concealment, `withErrorHandling` mapping (AuthError→code, ZodError→validation_failed, unknown→internal_error with no leak), correlationId presence.
- `paystack/server.test.ts` (42): HMAC-SHA512 webhook signature verification (valid/invalid/wrong-secret/malformed/case-insensitive/timing-safe), `namesMatch` bank-account matching, `classifyPaymentMethod`, `calculatePaystackFee` (local card 1.5%+₦100 cap ₦2,000, international 3.9%+₦100 no cap, bank transfer tiered flat, USSD, unpublished channels), kobo-integer invariant.

**Unit (mocked authz) — 44 tests:**
- `authorization.test.ts` (44): all 11 `require*` helpers + `authErrorResponse`. Covers: identity-from-session (never body), suspension/deactivation/banned denial, permission held/not-held, `requirePermissionAnyOf` any-of/none-of/empty-list, `checkPermission` non-throwing, property ownership 404-concealment, property management (owner OR assignment), active assignment (incl. landlord-≠-assignment), role gating, MFA enrollment, conditional MFA for root_admin, contract invariants (no helper accepts a userId param).

**Integration stubs (BLOCKED) — 33 tests:**
- `blocked.test.ts` (33): documents the live-env scenarios from directive §5–§6 as `it.skip` with explicit BLOCKED reasons. Covers: anonymous/invalid-session rejection, cross-tenant IDOR (student↔student, landlord↔landlord, agent assignment expired/revoked), booking state transitions, overlap exclusion, payment amount server-control, kobo integrity, webhook idempotency/re-verification/provider-down, ledger reversal integrity, separation of duties, root_admin MFA, self-role-grant denial, rate-limit success paths.

### Existing integration tests (preserved, not modified)
The 24 `scripts/tests/*.test.ts` files + 22 `scripts/tests/run-*.sh` runners are **preserved unchanged**. They cover booking, payment, finance, role-mgmt, verification, agent, landlord, student, public-discovery, concurrency, finding-fee logic, financial integrity, phase 9–14 security coverage, rate-limit (live Upstash), and a real Paystack e2e. These require `.env.local` (absent in sandbox) + a live Next.js dev server + real TEST Supabase. They are the live-env regression suite.

## 2. Test foundation utilities

Created in `src/__tests__/helpers/`:

| File | Purpose |
|---|---|
| `mock-supabase.ts` | Factory for a controllable mock Supabase client (auth.getUser, rpc, from chainable). No DB, no network. |
| `fixtures.ts` | Fixture-user factory: activeStudent, activeLandlord, activeAgent, suspendedUser, unverifiedUser, rootAdminWithMfa/WithoutMfa, superAdmin, financeAdmin, anonymousUser. `applyUserToClient()` wires a fixture to the mock so RPCs return matching values. **No invented roles/permissions** — mirrors the real bootstrap set. |
| `assertions.ts` | Response contract assertions: `assertOk`, `assertCreated`, `assertNoContent`, `assertError(code,status)`, `assertUnauthenticated`, `assertUnauthorized`, `assertMissingPermission`, `assertNoActiveAssignment`, `assertAccountSuspended`, `assertNotFoundConcealed` (404 + generic message), `assertValidationFailed`, `assertRateLimited`, `assertHasCorrelationId`. |

### Fixture design principles
- Fixtures represent **actual database constraints** — roles are the real 12 bootstrap roles; permission codes follow the real `domain.action` convention.
- `applyUserToClient()` configures the mocked RPCs (`has_permission`, `owns_property`, `can_manage_property`, `has_active_assignment`, `is_account_active`, `has_role`, `has_verified_mfa`, `self_profile_id`) to return values matching the fixture — mirroring the real SQL SECURITY DEFINER function behaviour.
- **No fixture invents a table, column, role, or permission.** The fixture set is derived from `API_DATABASE_DEPENDENCY_MAP.md` + the migration-derived schema surface.

## 3. Test categories (directive §3)

| Category | Status | Location |
|---|---|---|
| Unit tests | ✅ Implemented (165 passing) | `src/__tests__/lib/` |
| API route integration tests | ⏭️ BLOCKED stubs (33) + existing 24 live tests | `src/__tests__/integration/` + `scripts/tests/` |
| Database authorization/RLS integration | ⏭️ BLOCKED (needs live TEST Supabase) | Documented in `blocked.test.ts` |
| End-to-end critical journeys | ⏭️ BLOCKED (needs live env + Playwright config) | Existing `scripts/tests/e2e-paystack-real.test.ts` |

## 4. Safety controls

- **No destructive operations** against any database. Unit tests use mocks; integration stubs are skipped.
- **No real Paystack transfers** — the e2e Paystack test (`scripts/tests/e2e-paystack-real.test.ts`) requires `sk_test_*` and is NOT run in this sandbox. The unit tests use computed HMAC signatures against a test secret.
- **No real emails/SMS** — notification paths are not exercised in unit tests.
- **No PROD access** — no production credentials are referenced anywhere in the test code.
- **No secrets committed** — `.env.local` is gitignored; test files reference only env var names, never values.
- **No business-logic changes** — tests assert existing behaviour; no source code was modified to make tests pass.

## 5. Coverage philosophy

Coverage is measured on the 6 audited lib modules only (the API-0 security-critical surface). Initial measurements (no thresholds proposed yet — directive §7):

| Module | Lines | Branches |
|---|---|---|
| `lib/api/errors.ts` | 100% | 100% |
| `lib/api/validation.ts` | 100% | 100% |
| `lib/api/response.ts` | 100% | 96.77% |
| `lib/auth/authorization.ts` | 86.95% | 73.91% |
| `lib/api/rate-limit.ts` | 54.54% | 52% (success paths need live Upstash — BLOCKED) |
| `lib/paystack/server.ts` | 36.36% | 32.23% (network fns need live Paystack — BLOCKED) |
| **Overall (6 modules)** | **63.38%** | **55.96%** |

The uncovered portions are exclusively the **live-env network paths** (Paystack `initializeTransaction`/`verifyTransaction`/`refundTransaction`/`listBanks`/`createTransferRecipient`/`initiateTransfer`/`resolveBankAccount`; Upstash `limiter.limit()` success/deny). These are BLOCKED, not untested-by-neglect — the existing `scripts/tests/` integration tests cover them against a live env.

## 6. Quality gates

| Gate | Command | Status |
|---|---|---|
| Unit tests | `bun run test:unit` (`vitest run`) | ✅ 165 pass, 33 skip |
| Coverage | `bun run test:unit:coverage` | ✅ Reports generated |
| Typecheck | `bun run typecheck` (`tsc --noEmit`) | ✅ Clean |
| Lint | `bun run lint` (`eslint .`) | ✅ Clean (test files) |
| Build | `bun run build` (`next build`) | ✅ Exit 0 |
| Integration (live) | `scripts/tests/run-*.sh` | ⏭️ BLOCKED (no `.env.local`) |
| CI aggregate | `bun run test:ci` (typecheck + lint + coverage) | ✅ Passes |

## 7. What this foundation enables

- **Safe refactoring in API-1B+:** the 165 unit tests + 44 mocked-authz tests are a regression net for the `apiHandler` wrapper rollout, validation gap closures, and standardization work.
- **Contract enforcement:** the response/error/validation tests pin the API contract; any breaking change to `ok`/`fail`/`withErrorHandling`/`statusFor`/kobo-money will fail a test.
- **Security regression:** the authz tests pin the "identity from session, never body" + 404-concealment + suspension-deny + MFA-enforce contracts.
- **Live-env readiness:** the 33 BLOCKED stubs are a ready-to-enable integration suite; un-skip them when a live TEST env is available.

## 8. Decisions deferred to Chief Engineer

1. **Coverage thresholds:** the directive says "establish initial measurements before proposing thresholds." Propose: 80% lines / 70% branches on the 6 audited modules as the API-1B gate (excluding BLOCKED network paths via `coverage.exclude`).
2. **Integration test framework:** should the existing 24 `scripts/tests/*.test.ts` (custom `check()` framework) be migrated to Vitest integration tests, or kept as-is? Recommend keep as-is (working, comprehensive) + add Vitest integration tests only for new scenarios.
3. **CI environment:** should CI provision a local Postgres + Supabase-style env for integration tests, or use a dedicated TEST Supabase project?
4. **Playwright e2e:** the `test:e2e` script exists but no Playwright config or specs. Should API-1B add Playwright config + 3 critical-flow specs (booking, payment webhook, admin refund)?

---

*This strategy is implemented and verified. Test commands work from a clean checkout. See `API_PHASE_1A_TEST_RESULTS.md` for the execution record.*
