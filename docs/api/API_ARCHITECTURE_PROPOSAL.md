# API_ARCHITECTURE_PROPOSAL

**Phase:** API-0
**Date:** 2026-11-26
**Status:** Proposal for Chief Engineer approval — do not implement until approved

## Executive summary

The existing API architecture is sound and should be **evolved, not replaced**. This proposal recommends: (1) a shared `apiHandler` wrapper that makes auth, rate-limiting, error handling, and logging consistent and mandatory by default; (2) a thin domain-based route organization that preserves the current role-scoped URL structure (no separate implementations per role); (3) a documented admin-client allowlist; (4) a Next.js middleware for edge-level session refresh + defense-in-depth auth redirect; (5) structured logging via pino. The proposal explicitly avoids duplicating business logic per role — the same endpoint serves different users, with returned data and permitted operations determined by authorization.

## 1. Route organization by business domain

### Current state
Routes are organized as `/api/v1/{role}/{domain}/...` (e.g. `/api/v1/student/bookings`, `/api/v1/landlord/bookings`, `/api/v1/agent/bookings`). This is role-scoped, not domain-scoped.

### Recommendation: keep role-scoped URLs, share domain logic
**Do not restructure URLs.** The role-scoped structure is intentional and correct for NetLodge:
- Different roles see different projections of the same data (a student sees their booking; a landlord sees bookings on their properties; an agent sees bookings on assigned properties).
- Role-scoped URLs make authorization explicit in the path and simplify RLS scoping.
- The directive says "avoid separate duplicate implementations for every user role" — this is achieved by **sharing service-layer functions**, not by merging URLs.

**Pattern:**
```
/api/v1/student/bookings    → listOwnBookings(profileId)   // RLS: student_id = profileId
/api/v1/landlord/bookings   → listPropertyBookings(profileId) // RLS: property.landlord_id = profileId
/api/v1/agent/bookings      → listAssignedBookings(profileId) // RLS: active assignment exists
```
Each route is a thin handler that calls a shared service function with a different RLS-scoped query. The service functions live in `src/lib/api/services/{domain}.ts` and are reused, not duplicated.

**New domains** should follow the same pattern: role-scoped URL, shared service function.

## 2. Shared authentication middleware

### Current state
Each route calls `requireAuth()` / `requirePermission()` / `requireAccountActive()` explicitly at the top of the handler. This is correct but easy to forget in a new route.

### Recommendation: `apiHandler` wrapper with mandatory auth
Create `src/lib/api/handler.ts`:

```typescript
type AuthMode = "public" | "session" | "active" | "permission" | "ownership" | "assignment" | "cron" | "webhook" | "worker";

interface ApiHandlerOptions {
  auth: AuthMode;
  permission?: string | string[];   // for "permission" mode
  rateLimit?: "read" | "mutation" | "none";  // default: derived from HTTP method
  validate?: { body?: ZodSchema; query?: ZodSchema; params?: ZodSchema };
}

export function apiHandler(
  opts: AuthOptions,
  fn: (ctx: { request: Request; user: AuthenticatedUser; params: Record<string,string>; body: any; query: any }) => Promise<Response>
): (request: Request, ctx: { params }) => Promise<Response> {
  return async (request, ctx) => {
    return withErrorHandling(async () => {
      // 1. Auth (mode-dependent)
      const user = await resolveAuth(opts.auth, opts.permission);
      // 2. Rate limit (default: mutation for POST/PATCH/PUT/DELETE, read for GET)
      const tier = opts.rateLimit ?? (["POST","PATCH","PUT","DELETE"].includes(request.method) ? "mutation" : "read");
      if (tier !== "none") {
        const rl = await enforceRateLimit(`${user?.profileId ?? 'anon'}:${request.url}`, tier);
        if (rl) return rl;
      }
      // 3. Validation
      const { body, query, params } = await validateRequest(request, ctx.params, opts.validate);
      // 4. Structured logging (request start)
      logRequest({ user, route: request.url, method: request.method });
      // 5. Handler
      const response = await fn({ request, user, params, body, query });
      // 6. Structured logging (request end + status)
      logResponse({ user, route: request.url, status: response.status });
      return response;
    });
  };
}
```

**Benefits:**
- Auth, rate-limiting, validation, error handling, and logging become mandatory-by-default.
- A new route that forgets auth is a compile error (the `auth` option is required).
- Rate limiting is universal (closes GAP-3).
- Structured logging is automatic (closes GAP-4).

**Migration:** Existing routes can adopt `apiHandler` incrementally. New routes MUST use it.

## 3. Centralized authorization helpers

### Current state
`src/lib/auth/authorization.ts` already provides 11 typed helpers. This is excellent.

### Recommendation: keep as-is, add one composite helper
The existing helpers are correct and well-documented. Add a single `authorize()` composite for complex cases:

```typescript
async function authorize(opts: {
  permission?: string | string[];
  propertyOwnership?: string;       // propertyId
  propertyManagement?: string;      // propertyId
  activeAssignment?: { propertyId: string; minScope?: AssignmentScope };
  role?: string;
  mfa?: boolean;
}): Promise<AuthenticatedUser>
```

This lets a route express its authz declaratively without chaining multiple helpers. The `apiHandler` wrapper calls `authorize()` based on the `auth` mode.

**No changes to the SQL-level RPCs** — `has_permission`, `owns_property`, `can_manage_property`, `has_active_assignment`, `is_account_active`, `has_role`, `has_verified_mfa` remain the authoritative checks.

## 4. Request and response schemas

### Current state
- Responses: consistent `{ data }` / `{ error: { code, message, correlationId, details? } }` via `ok()` / `fail()`.
- Requests: Zod schemas inline per route; shared schemas in `src/lib/api/validation.ts`.

### Recommendation: formalize per-domain request schemas
Create `src/lib/api/schemas/{domain}.ts` for each domain (e.g. `bookings.ts`, `properties.ts`, `payments.ts`). Export request body/query schemas. This:
- Reduces duplication (the same `createBookingSchema` is used by the route + the service function + tests).
- Makes the API contract explicit and importable.
- Enables generating OpenAPI specs from Zod schemas (future).

**Response envelope:** keep the current `{ data, meta? }` / `{ error }` shape. Add `meta` for pagination (`{ page, perPage, total }`) — some routes already do this, make it universal.

## 5. Consistent error responses

### Current state
19 stable error codes in `src/lib/api/errors.ts`. `withErrorHandling` converts `AuthError` to structured responses. 404s conceal existence.

### Recommendation: extend error codes + add retry-after for rate limits
- Add `RATE_LIMITED` (already exists) — ensure the response includes a `Retry-After` header.
- Add `SERVICE_UNAVAILABLE` for fail-closed rate-limit (Redis down).
- Keep the 404-concealment pattern for all ownership failures.
- **Do not** add stack traces or internal details to error responses (current behavior is correct).

## 6. Pagination and filtering

### Current state
- `paginationSchema` (`page`, `perPage` max 100, default 20).
- Some routes use `per_page` (snake_case), others `perPage` (camelCase). **Inconsistency.**

### Recommendation: standardize on camelCase (`page`, `perPage`)
- Update `paginationSchema` consumers to use `perPage`.
- Filter parameters: domain-specific, defined in per-domain schemas.
- Sort: `sort=field:asc|desc` — standardize via a `sortSchema`.
- Response `meta`: `{ page, perPage, total, totalPages }`.

## 7. Rate limiting

### Current state
`enforceRateLimit(identifier, tier)` exists. Two tiers: mutation (10/min, fail-closed), read (60/min, fail-open). Only 4 routes use it.

### Recommendation: make it mandatory via `apiHandler`
- Default tier derived from HTTP method (mutation for POST/PATCH/PUT/DELETE, read for GET).
- Override per route via `apiHandler` option.
- Identifier: `${profileId}:${routePattern}` (not full URL, to prevent identifier explosion from query params).
- **Anonymous routes** (public): rate-limit by IP (`x-forwarded-for`) at a stricter tier (e.g. 30/min).
- **Cron/webhook routes**: exempt (authenticated by secret).

## 8. Idempotency for transactional requests

### Current state
- `booking_idempotency_keys` table with UNIQUE on `(user_id, key, operation)`.
- `create_booking()` RPC checks idempotency.
- `Idempotency-Key` header supported on booking creation.
- `webhook_events` table with UNIQUE on `(event_type, reference)` for webhook idempotency.

### Recommendation: extend idempotency to all mutation routes
- Accept `Idempotency-Key` header on all POST/PATCH/PUT/DELETE routes that have side effects (payments, refunds, payouts, cancellations, config changes).
- Store in a generic `idempotency_keys` table: `(profile_id, key, route, response_body, expires_at)`.
- On repeat request with same key: return the cached response.
- The `apiHandler` wrapper can enforce this centrally.

**Business rule preserved:** financial operations already enforce idempotency via RPCs; this extends the pattern to non-financial mutations.

## 9. Audit logging

### Current state
- `audit_logs` table (FORCE RLS, no-delete trigger).
- Sensitive operations (role assign, refund/payout approve, config approve) write to `audit_logs` inside their SECURITY DEFINER RPCs.

### Recommendation: extend audit logging to all state-changing operations
- Add an `audit()` helper called by the `apiHandler` wrapper for POST/PATCH/PUT/DELETE routes.
- Log: `actor_profile_id`, `action`, `route`, `params`, `correlationId`, `timestamp`, `result_status`.
- For financial operations, the RPC already logs — the app-layer log is supplementary (for non-financial mutations like profile updates, ticket creation).

## 10. API versioning

### Current state
- `/api/v1/` prefix on all authenticated routes.
- No v2 exists.

### Recommendation: path-based versioning, header-based negotiation for breaking changes
- **Path-based** (`/api/v1/`, `/api/v2/`) for major versions — clear, cacheable, easy to route.
- When introducing v2: keep v1 alive (deprecated) for a documented deprecation period. v2 routes can share service functions with v1 (different response shapes only).
- **No header-based versioning** (adds complexity, breaks caching).
- Version in the response header: `X-API-Version: v1`.

## 11. Webhook verification

### Current state
- Paystack webhook: HMAC-SHA512 + timing-safe comparison + server-side re-verification. Exemplary.

### Recommendation: document the webhook verification pattern as the standard
- Any future webhook (e.g. Cloudinary, email bounce) must follow the same pattern:
  1. Read raw body (not parsed JSON — needed for signature).
  2. Verify signature (timing-safe).
  3. Parse verified payload.
  4. Re-verify with the provider's server-side API (never trust the webhook payload alone).
  5. Process idempotently (unique constraint on event ID).
  6. Return 200 to stop retries (even for invalid payloads, to prevent retry storms).

## 12. Background job isolation

### Current state
- Cron routes: CRON_SECRET bearer, constant-time comparison.
- Internal worker: worker secret.
- Notification outbox: processing lease prevents duplicate delivery.

### Recommendation: formalize the cron/worker auth contract
- Document `CRON_SECRET` and worker secret requirements in the deployment runbook.
- Add a `requireCronSecret()` and `requireWorkerSecret()` helper to the `apiHandler` options (mode `"cron"` / `"worker"`).
- Ensure cron routes use `serviceClient()` (admin) ONLY for operations that need it, and that each operation is independently authorized (the cron's purpose is the authorization).
- **Job isolation:** each cron route should be idempotent (safe to retry) and log its run to `audit_logs` or a dedicated `cron_runs` table.

## 13. Admin client allowlist

### Recommendation: create `src/lib/api/admin-allowlist.ts`
A documented, reviewed list of routes permitted to use `serviceClient()` / `createAdminClient()`:

```typescript
export const ADMIN_CLIENT_ROUTES = [
  "/api/cron/config-activate",
  "/api/cron/notification-worker",
  "/api/cron/process-agent-commissions",
  "/api/cron/process-deletions",
  "/api/cron/reconciliation",
  "/api/cron/retention",
  "/api/cron/risk-scan",
  "/api/cron/saved-searches",
  "/api/cron/security-drift",
  "/api/internal/notification-worker",
  "/api/webhooks/paystack",
] as const;
```

The `apiHandler` wrapper (mode `"cron"` / `"webhook"` / `"worker"`) implicitly allows admin client use. Any other route that imports `serviceClient()` triggers a lint error.

## 14. What NOT to change

- **Do not merge role-scoped URLs** into domain-scoped URLs. The role-scoped structure is correct.
- **Do not replace the Supabase client** with a custom ORM. The typed Supabase client + RLS + RPCs is the right architecture.
- **Do not move authz to the application layer.** The DB (RLS + SECURITY DEFINER RPCs) remains authoritative.
- **Do not add Server Actions.** Route handlers are the correct pattern for an auditable API.
- **Do not change the response envelope.** `{ data }` / `{ error }` is correct.
- **Do not change business rules.** All 14 rules in §8 of the directive are preserved.

## 15. Migration strategy

1. **API-1:** Introduce `apiHandler` wrapper + admin allowlist + structured logging. Migrate 5-10 high-traffic routes as a pilot. Establish test baseline (see `API_PHASE_0_TEST_BASELINE.md`).
2. **API-2:** Migrate remaining routes to `apiHandler`. Close validation gaps (55 partial routes). Add idempotency to non-financial mutations.
3. **API-3:** Add Next.js middleware for edge-level session refresh + auth redirect. Clean up `security-drift` dead code. Standardize pagination params.
4. **API-4:** OpenAPI spec generation from Zod schemas. API documentation site.

Each phase is incremental and reversible. No big-bang rewrite.

## 16. Decision required from Chief Engineer

1. Approve the `apiHandler` wrapper as the standard for new routes + migration target for existing routes.
2. Approve the admin-client allowlist approach (lint-enforced).
3. Approve structured logging via pino.
4. Approve the Next.js middleware addition (API-3).
5. Approve camelCase pagination params standardization (`perPage`, not `per_page`).
6. Approve the idempotency extension to non-financial mutations.
7. Confirm the availability / refund-request / payout-request / landlord-agent-notification flow gaps (domains 4/8/10/12/15) — are these missing routes or intentional design?

---

*This is a proposal. No code changes until Chief Engineer approval.*
