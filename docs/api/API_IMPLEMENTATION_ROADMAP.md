# API_IMPLEMENTATION_ROADMAP

**Phase:** API-0
**Date:** 2026-11-26
**Status:** Proposed sequence — pending Chief Engineer approval

## Executive summary

The roadmap is incremental and reversible. It prioritizes: (1) establishing a test baseline (zero tests today = highest risk), (2) closing security gaps (rate limiting, defense-in-depth), (3) standardizing validation, (4) observability, (5) documentation. No big-bang rewrite. Each phase delivers standalone value and can ship independently.

## Prioritization criteria

- **Security gaps first** — anything that could allow unauthorized access or abuse.
- **Safety net before change** — tests before refactoring.
- **Low-risk, high-value** — standardization before new features.
- **No business-rule changes** — all 14 rules in §8 preserved.

## Phase API-1: Test baseline + security hardening (2-3 weeks)

### Goals
Establish the safety net and close the highest-priority security gaps.

### Tasks
1. **Test baseline** (see `API_PHASE_0_TEST_BASELINE.md`):
   - Set up Vitest with a Supabase test fixture (local Postgres or TEST environment, read-only).
   - Write unit tests for the 11 authorization helpers (`requireAuth`, `requirePermission`, etc.).
   - Write integration tests for the 5 most critical routes: `POST /api/v1/student/bookings` (create), `POST /api/webhooks/paystack` (payment confirmation), `POST /api/v1/admin/finance/refunds/[id]/approve` (refund approval), `POST /api/v1/admin/users/[id]/roles` (role assign), `GET /api/v1/me` (identity).
   - Write authz denial tests: unauthenticated → 401, suspended → 403, wrong tenant → 404, missing permission → 403.
   - Target: 20% route coverage (38 of 191 routes).

2. **`apiHandler` wrapper** (Architecture Proposal §2):
   - Implement `src/lib/api/handler.ts`.
   - Migrate 5-10 high-traffic routes as a pilot (student bookings, public properties, me).
   - Add lint rule: new routes MUST use `apiHandler`.

3. **Admin client allowlist** (Architecture Proposal §13):
   - Create `src/lib/api/admin-allowlist.ts`.
   - Add lint rule: `serviceClient()` / `createAdminClient()` imports restricted to allowlisted files.
   - Audit all existing `serviceClient()` call sites (confirm independently authorized).

4. **Rate-limit adoption** (GAP-3):
   - Via `apiHandler`, make rate limiting default-on for migrated routes.
   - Public routes: IP-based rate limiting (30/min).

### Exit criteria
- 20% route test coverage.
- `apiHandler` wrapper shipped, 5-10 routes migrated.
- Admin client allowlist enforced by lint.
- Rate limiting active on migrated routes.

## Phase API-2: Validation + standardization (2-3 weeks)

### Goals
Close the 55 validation gaps and standardize API conventions.

### Tasks
1. **Close validation gaps** (55 partial routes):
   - Add Zod query schemas to all GET routes.
   - Add Zod body schemas to the 6 mutation routes missing them (see Inventory §3).
   - Migrate all 191 routes to `apiHandler` (validation becomes mandatory).

2. **Standardize pagination** (Architecture Proposal §6):
   - Migrate all routes to camelCase `page` / `perPage`.
   - Add `meta: { page, perPage, total, totalPages }` to all paginated responses.

3. **Idempotency extension** (Architecture Proposal §8):
   - Add `Idempotency-Key` header support to non-financial mutations (cancellations, config changes, ticket creation).
   - Create generic `idempotency_keys` table + helper.

4. **Audit logging extension** (Architecture Proposal §9):
   - Add `audit()` helper to `apiHandler` for POST/PATCH/PUT/DELETE routes.
   - Log non-financial state changes (financial ops already logged by RPCs).

5. **Domain service functions** (Architecture Proposal §1):
   - Extract shared service functions to `src/lib/api/services/{domain}.ts` for the top 5 domains (bookings, properties, payments, verification, support).

### Exit criteria
- 0 partial routes (all 191 have validation).
- All routes on `apiHandler`.
- Pagination standardized.
- Idempotency on all mutation routes.
- 50% route test coverage.

## Phase API-3: Observability + middleware (1-2 weeks)

### Goals
Improve observability and add edge-level defense-in-depth.

### Tasks
1. **Structured logging** (GAP-4):
   - Add pino logger.
   - Log request start/end with `correlationId`, `profileId`, `route`, `method`, `status`, `duration`.
   - Log authz denials (401/403/404) with `permissionCode`.

2. **Next.js middleware** (GAP-5):
   - Add `src/middleware.ts` for session refresh (Supabase SSR pattern).
   - Edge-level auth redirect for `/(app)/` pages.
   - Return 401 for unauthenticated `/api/v1/` requests (except public routes) — defense-in-depth, not a replacement for per-route checks.

3. **Defense-in-depth for RLS-only routes** (GAP-1):
   - Add explicit `requirePermission` or `requireAccountActive` to the 38 RLS-only routes.
   - **Chief Engineer adjudication (2026-12-02):** Legitimate own-row access
     protected by authenticated identity, self-scoped queries, and verified
     RLS satisfies the security objective without redundant application-level
     ownership comparisons. The original "add `requirePermission` to all 38"
     wording is superseded: a route is compliant when its identity comes from
     the session, its queries are self-scoped, RLS independently enforces the
     boundary, no service-role path bypasses the protection, and no
     client-supplied identity/ownership value is trusted. See
     `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §6 for the five-pattern
     classification (own-row RLS, explicit app ownership, RPC-enforced,
     mixed, genuinely unprotected).

4. **Account-active check for `requireAuth`-only routes** (GAP-2):
   - Audit the 6 routes; add `requireAccountActive()` unless intentionally accessible to suspended users.

5. **Clean up `security-drift` dead code** (GAP-7):
   - Remove the commented-out `information_schema` PostgREST query.
   - Replace with a SECURITY DEFINER RPC that returns drift data, or simplify the route to the working checks.

### Exit criteria
- Structured logging on all routes.
- Next.js middleware active.
- 0 RLS-only routes without app-layer check. **Chief Engineer adjudication
  (2026-12-02):** an own-row RLS-protected route (authenticated identity +
  self-scoped query + verified RLS, no service-role bypass, no trusted
  client identity) satisfies this criterion. The criterion is met when no
  route is *genuinely unprotected* — i.e. operates on a non-owned resource
  without an app-layer ownership check, RPC authorization, or RLS
  row-visibility. See `API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` §6.
- `security-drift` cron cleaned up.
- 70% route test coverage.

## Phase API-4: Documentation + OpenAPI (1-2 weeks)

### Goals
Make the API self-documenting and consumable.

### Tasks
1. **OpenAPI spec generation**:
   - Generate OpenAPI 3.1 spec from Zod schemas (via `zod-to-openapi` or similar).
   - Document all 191 routes with request/response examples.

2. **API documentation site**:
   - Deploy a static API reference (e.g. Scalar, Stoplight) from the OpenAPI spec.
   - Include the authorization model, error codes, pagination, idempotency, and rate-limiting docs.

3. **Frontend/backend permission mapping** (Database Dependency Map §4):
   - Document the mapping between frontend `Action` type and backend permission codes.

4. **Runbook updates**:
   - Document `CRON_SECRET`, worker secret, `PAYOUTS_ENABLED` requirements.
   - Document the admin client allowlist.
   - Document the webhook verification standard.

### Exit criteria
- OpenAPI spec published.
- API documentation site live.
- 90% route test coverage.

## Out-of-scope (requires separate approval)

- **Availability API route** (domains 4/8): if confirmed missing, add in a focused sub-phase. Do NOT build without confirming the intended flow with the app owner.
- **Refund request creation** (domain 10): if confirmed missing, design the student refund-request flow with the product owner. Business rule: refunds require admin approval (separation of duties).
- **Payout request creation** (domain 12): if confirmed missing, design the landlord/agent payout-request flow. Business rule: payouts disabled until `PAYOUTS_ENABLED` + verification gates.
- **Landlord/agent notifications** (domain 15): if confirmed missing, add `GET /api/v1/landlord/notifications` and `GET /api/v1/agent/notifications` reusing the student pattern.

## Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Test baseline too slow to write | MEDIUM | MEDIUM | Prioritize 5 critical routes; expand incrementally |
| `apiHandler` migration introduces bugs | MEDIUM | HIGH | Migrate 5-10 routes first; full test coverage before expanding |
| Rate limiting blocks legitimate traffic | LOW | MEDIUM | Fail-open for reads; tune limits based on production metrics |
| Middleware breaks session refresh | LOW | HIGH | Test thoroughly on TEST; staged rollout |
| Admin allowlist too restrictive | LOW | LOW | Allowlist is additive; expand via PR review |

## Dependency graph

```
API-1 (tests + apiHandler pilot + allowlist + rate-limit)
  ↓
API-2 (validation gaps + standardization + idempotency + audit)
  ↓
API-3 (logging + middleware + defense-in-depth + cleanup)
  ↓
API-4 (OpenAPI + docs)
```

Each phase depends on the previous. No parallelization within phases (sequential tasks). Phases can overlap with other work (frontend, database) if dependencies are respected.

## Estimated timeline

| Phase | Duration | Cumulative |
|---|---|---|
| API-1 | 2-3 weeks | 2-3 weeks |
| API-2 | 2-3 weeks | 4-6 weeks |
| API-3 | 1-2 weeks | 5-8 weeks |
| API-4 | 1-2 weeks | 6-10 weeks |
| **Total** | **6-10 weeks** | |

Estimates assume 1 backend engineer. Add 30% buffer for unknowns.

## Success metrics

- **Security:** 0 unsafe routes (maintained), 100% rate-limit coverage, 0 admin-client misuse.
- **Reliability:** 100% route test coverage, < 0.1% 5xx error rate.
- **Consistency:** 100% routes on `apiHandler`, 100% validation coverage, standardized pagination.
- **Observability:** structured logs on all routes, correlation IDs in 100% of responses.
- **Documentation:** OpenAPI spec covering 100% of routes.

## Chief Engineer approval gates

- **Gate 1 (end of API-1):** Review `apiHandler` design + test baseline. Approve before API-2.
- **Gate 2 (end of API-2):** Review validation coverage + standardization. Approve before API-3.
- **Gate 3 (end of API-3):** Review middleware + logging. Approve before API-4.
- **Gate 4 (end of API-4):** Review OpenAPI docs. API programme complete.

No phase proceeds without Chief Engineer approval at the preceding gate.

---

*This roadmap is a proposal. No implementation until Chief Engineer approval.*
