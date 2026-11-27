# API-1B Handler Design — Shared `apiHandler`

**Programme:** NetLodge API — Stage 2 (API-1B: API Handler Pilot)
**Stage:** B1 — Discovery and Design
**Author:** Engineering (automated)
**Date:** 2026-11-27
**Status:** Design complete. Implementation authorized only for the B2/B3 pilot (≤3 routes).

---

## 1. Objective

Introduce a single shared `apiHandler` that codifies the **existing** route-handler convention used by 180 of 191 API routes — without changing any route's behaviour, response contract, or authorization semantics. The handler is a thin orchestration layer; the **database (RLS + SECURITY DEFINER functions) remains the authoritative security boundary**, exactly as today.

This is an incremental pilot. It does **not** refactor all 191 routes. It converts ≤3 representative routes (B2) and proves contracts are preserved (B4).

---

## 2. Discovery — the existing convention

Inspection of the working tree confirms a highly consistent pattern. Counts across all 191 `route.ts` files:

| Convention element | Routes using it |
|---|---|
| `withErrorHandling(async () => { ... })` wrapper | 180 / 191 |
| `ok(...)` / `fail(...)` / `created(...)` response helpers | 180 / 191 |
| `enforceRateLimit(key, tier)` | 170 / 191 |
| `requirePermission(...)` / `requireAuth()` / `getCurrentUser()` | 126 / 191 |
| `createTypedClient()` (typed SSR Supabase) | 160 / 191 |

The 11 routes that do **not** follow the pattern are all **webhooks, cron jobs, and internal workers** (see §6 — these are explicit exceptions and are out of scope for the pilot).

### 2.1 The canonical route body (extracted from real routes)

```typescript
export function GET(request: Request) {
  return withErrorHandling(async () => {
    // 1. Auth: resolve identity + permission (throws AuthError → caught)
    const { profileId } = await requirePermission("student.bookings.read_own");
    // 2. Rate limit: returns NextResponse | null
    const rl = await enforceRateLimit(`${profileId}:student:bookings:list`, "read");
    if (rl) return rl;
    // 3. Parse + validate query/body (Zod safeParse → fail on error)
    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    // 4. Business logic with the typed client
    const supabase = await createTypedClient();
    const { data, error, count } = await supabase.from("...").select(...);
    // 5. Success
    return ok(data, { pagination: { page, perPage, total: count ?? 0 } });
  });
}
```

This is the exact sequence the `apiHandler` will codify.

### 2.2 Existing helper contracts (preserved, not replaced)

| Helper | Location | Role in the handler |
|---|---|---|
| `withErrorHandling(fn)` | `src/lib/api/response.ts:59` | Catches `AuthError` (→ 401/403/404/400/500), `ZodError`-like (→ 400 validation_failed), and unknown (→ 500 internal). The `apiHandler` is built **on top of** this — it does not replace it. |
| `ok` / `created` / `noContent` / `fail` | `src/lib/api/response.ts:23-56` | Response serialization. Used unchanged. |
| `requireAuth` / `requirePermission` / `requirePermissionAnyOf` / `requireRole` / `requireAccountActive` / `requireMfa` / `getCurrentUser` / `requirePropertyOwnership` / `requirePropertyManagement` / `requireActiveAssignment` | `src/lib/auth/authorization.ts` | Identity + authorization. **The handler delegates to these inside the handler body** — it does not re-implement them. |
| `enforceRateLimit(key, tier)` | `src/lib/api/rate-limit.ts:84` | Rate limiting. `"read"` tier fails open; `"mutation"` tier fails closed (503). Returns `NextResponse \| null`. |
| `uuidSchema`, `paginationSchema`, `koboAmount`, `nairaToKobo`, etc. | `src/lib/api/validation.ts` | Zod schemas. Routes pass their own schemas to the handler. |
| `createTypedClient()` | `src/lib/supabase/typed-server.ts:14` | Typed SSR Supabase client (cookie session, RLS-respecting). |

### 2.3 Correlation ID

`fail()` generates a fresh UUID v4 per call (`response.ts:41`) unless `opts.correlationId` is supplied. The handler does **not** change this. Where a route wants to link a log to a response (as GAP-F3 Part 1 does), the route generates one CID and passes it to both — that pattern is preserved and the handler does not interfere.

---

## 3. Proposed handler interface

```typescript
// src/lib/api/handler.ts

import { withErrorHandling, ok, fail, type ApiErrorCode } from "@/lib/api/response";
import { enforceRateLimit, type LimitTier } from "@/lib/api/rate-limit";
import { requirePermission, requireAuth, getCurrentUser, type AuthenticatedUser } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import type { Database } from "@/lib/supabase/database.types";
import type { NextResponse } from "next/server";
import type { ZodType, infer as ZodInfer } from "zod";

/** The context handed to the route's business logic. */
export interface ApiContext<Auth extends "required" | "optional" | "none"> {
  request: Request;
  /** The typed SSR Supabase client (cookie session, RLS-respecting). */
  supabase: SupabaseClient;
  /** Resolved identity. Present when auth is "required" or "optional" (and a session exists). */
  user: Auth extends "required" ? AuthenticatedUser : AuthenticatedUser | null;
  /** Validated body (POST/PUT/PATCH) or null (GET/DELETE). */
  body: unknown;
  /** Validated query params. */
  query: Record<string, unknown>;
  /** Parsed path params (e.g. { id } from [id]). */
  params: Record<string, string>;
  /** A stable correlation id for this request (for linking logs to responses). */
  correlationId: string;
}

export interface ApiHandlerOptions<Auth extends "required" | "optional" | "none"> {
  /** Authorization mode. */
  auth: Auth;
  /** Permission code required (only valid with auth:"required"). Throws AuthError(403) if not held. */
  permission?: string;
  /** Rate-limit key suffix appended to the profile id (e.g. "student:bookings:list"). */
  rateLimit?: { key: string; tier: LimitTier };
  /** Zod schema for the JSON body (POST/PUT/PATCH). Omit for GET/DELETE. */
  bodySchema?: ZodType;
  /** Zod schema for the query string. Omit to skip query validation. */
  querySchema?: ZodType;
  /** Allowed to mutate (POST/PUT/PATCH/DELETE) — selects the rate-limit fail-closed tier. Implied by bodySchema. */
}

export type ApiHandlerFn<Auth extends "required" | "optional" | "none"> = (
  ctx: ApiContext<Auth>,
) => Promise<NextResponse>;

/**
 * Build a Next.js route-handler function from a business-logic callback.
 *
 * Orchestrates: error handling → auth → rate-limit → validation → business logic.
 * Delegates to the EXISTING helpers; does not re-implement auth, RLS, or error mapping.
 * The database remains the authoritative security boundary.
 */
export function apiHandler<Auth extends "required" | "optional" | "none" = "none">(
  options: ApiHandlerOptions<Auth>,
  handler: ApiHandlerFn<Auth>,
): (request: Request, ctx?: { params: Record<string, string> }) => Promise<NextResponse>;
```

### 3.1 Supported request methods

The handler is method-agnostic — a route exports `GET`/`POST`/`PATCH`/`DELETE` by calling `apiHandler(...)` once per method. This matches how routes are already structured (one exported function per method).

### 3.2 Authentication options

| `auth` value | Behaviour | Resolves identity via |
|---|---|---|
| `"required"` | `requireAuth()` (or `requirePermission(code)` if `permission` set). Throws `AuthError(401/403)` on failure → caught → structured 401/403. | `requireAuth` / `requirePermission` |
| `"optional"` | `getCurrentUser()` — resolves to `{user, profileId}` or `null`. Never throws. Used by public-discovery routes that personalize when signed in. | `getCurrentUser` |
| `"none"` | No auth step. Used by fully-public routes (e.g. `GET /api/public/properties`). | — |

**Identity is always session-derived** (via `getUser()` + `self_profile_id()`), never from a request body — the existing invariant, preserved.

### 3.3 Permission and ownership checks

- **Permission:** `options.permission` → `requirePermission(code)` (throws 403 if not held, after account-active check). Multi-permission routes can call `requirePermissionAnyOf` inside the handler body (the handler exposes `ctx.user` so the route can do additional checks).
- **Ownership / agent-assignment:** these are **resource-specific** (need a resource id from the path). The handler does **not** attempt to generalize them. Routes call `requirePropertyOwnership(ctx.params.id, ctx.supabase)` inside the handler body, exactly as today. This preserves the 404-concealment semantics and avoids forcing every route into one ownership model.

### 3.4 Validation flow

1. If `bodySchema` is set and the method has a body: `await request.json()` (wrapped — a parse failure → `fail("invalid_request", "Invalid JSON body")`), then `bodySchema.safeParse(body)` → `fail("validation_failed", ..., { details })` on error.
2. If `querySchema` is set: `querySchema.safeParse(Object.fromEntries(url.searchParams))` → same fail path.
3. Path params (`ctx.params`) are validated by the route's own schema inside the body if needed (preserving the existing per-route flexibility).

### 3.5 Error mapping

Unchanged from `withErrorHandling`:
- `AuthError` (has `.status`) → 401/403/404/400/500 with the error's message.
- ZodError-like (has `.issues`) → 400 `validation_failed` with `{ details: issues }`.
- Anything else → 500 `internal_error`, generic message (no internal leak).

The handler **does not** add new error codes or change status mappings.

### 3.6 Response serialization

Routes return `NextResponse` directly (via `ok`/`created`/`noContent`/`fail`). The handler does not wrap or transform the response — it returns whatever the handler callback returns. This guarantees the response contract is byte-identical to the pre-pilot route.

### 3.7 Correlation ID handling

The handler generates one `correlationId` per request (`randomUUID()`) and exposes it as `ctx.correlationId`. Routes that want it in the response pass it to `fail(..., { correlationId: ctx.correlationId })` (and/or to a `console.error` log). Routes that don't care simply ignore it — `fail()` still generates its own if none is passed, preserving today's behaviour exactly.

### 3.8 Rate-limit integration

If `options.rateLimit` is set:
- The key is `${ctx.user.profileId}:${options.rateLimit.key}` when authenticated, or `ip:${clientIp}:${options.rateLimit.key}` for `auth:"none"`/`"optional"` without a session. (The IP-derivation for anonymous routes is a **new** capability; existing anonymous routes today either skip rate-limiting or use a fixed key. The pilot does not convert anonymous routes, so this path is documented but not exercised in B2.)
- `enforceRateLimit(key, tier)` returns `NextResponse | null`; the handler returns it immediately if non-null (429/503).
- Tier `"read"` fails open; `"mutation"` fails closed — unchanged.

### 3.9 Internal errors not leaked

The handler inherits `withErrorHandling`'s no-leak guarantee: unknown errors → generic 500 with no message/details. Routes that capture structured RPC errors (the GAP-F3 Part 1 pattern) do so inside the handler body and explicitly choose what to surface — the handler never auto-injects internal details.

---

## 4. What the handler does NOT do (preserved invariants)

1. **Does not replace or weaken RLS.** All DB access is still via `createTypedClient()` (cookie session → `auth.uid()` → RLS). The handler adds no service-role access.
2. **Does not change authorization semantics.** `requirePermission` etc. are called unchanged; the DB's SECURITY DEFINER helpers (`has_permission`, `owns_property`, `can_manage_property`, `has_active_assignment`) remain authoritative.
3. **Does not change response contracts.** Status codes, error codes, body shapes, and correlation-ID behaviour are identical to the pre-pilot route.
4. **Does not add middleware.** No Next.js middleware is introduced (directive B3).
5. **Does not force all routes into one shape.** Ownership/assignment checks, custom RPC error mapping, and multi-step business logic stay in the route body.
6. **Does not handle webhooks, cron, or internal workers** (see §6).

---

## 5. Conversion contract (pre-pilot → post-pilot)

For a converted route, the following must be **identical**:

| Aspect | Pre-pilot | Post-pilot |
|---|---|---|
| Endpoint path | `/api/v1/...` | identical |
| Request body shape | Zod schema | identical schema |
| Query params | Zod schema | identical schema |
| HTTP status codes | `statusFor(code)` | identical |
| Error code strings | `ApiErrorCode` | identical |
| Error body shape | `{ error: { code, message, correlationId?, details? } }` | identical |
| Success body shape | `{ data, meta? }` | identical |
| Auth requirement | `requirePermission(code)` | identical (via `options.permission`) |
| Rate-limit key + tier | `${profileId}:...`, tier | identical |
| RLS enforcement | `createTypedClient()` | identical |

The B4 regression matrix verifies each of these per route.

---

## 6. Exceptions — webhooks, cron jobs, internal workers

These 11 routes are **excluded** from the `apiHandler` pattern by design. They have fundamentally different concerns (signature verification, cron-secret auth, service-role system processes, idempotency keys) that do not fit the standard auth→ratelimit→validate→logic flow. They are listed here so the pilot scope is unambiguous.

| Route | Why excluded |
|---|---|
| `src/app/api/webhooks/paystack/route.ts` | HMAC-SHA512 signature verification + idempotency-key dedup; raw `NextResponse.json`; no session auth. |
| `src/app/api/cron/process-agent-commissions/route.ts` | Cron-secret header auth; service-role system process. |
| `src/app/api/cron/process-deletions/route.ts` | Cron-secret; destructive system process. |
| `src/app/api/cron/security-drift/route.ts` | Cron-secret; security audit. |
| `src/app/api/cron/config-activate/route.ts` | Cron-secret; scheduled config activation. |
| `src/app/api/cron/saved-searches/route.ts` | Cron-secret; batch notification dispatch. |
| `src/app/api/cron/risk-scan/route.ts` | Cron-secret; batch risk scoring. |
| `src/app/api/cron/reconciliation/route.ts` | Cron-secret; ledger reconciliation. |
| `src/app/api/cron/retention/route.ts` | Cron-secret; data retention. |
| `src/app/api/cron/notification-worker/route.ts` | Cron-secret; queue drain. |
| `src/app/api/internal/notification-worker/route.ts` | Internal auth; queue drain. |

**The pilot (B2/B3) does not touch any of these.**

---

## 7. Design rationale — why this shape

1. **It matches what 180 routes already do.** The handler is a refactor of an existing pattern, not a new abstraction. This minimizes risk and makes the B4 contract comparison trivial.
2. **It's opt-in per method.** A route can convert `GET` but leave `POST` unconverted during the pilot — useful for incremental rollout.
3. **It keeps resource-specific auth in the body.** Ownership/assignment checks need a path param and a DB lookup; generalizing them would either over-fetch or under-check. Leaving them in the body preserves correctness.
4. **It preserves the DB as the security boundary.** The handler never bypasses RLS or the SECURITY DEFINER helpers.
5. **It's a thin layer.** ~60 lines of orchestration on top of existing, unit-tested helpers. No new security logic.

---

## 8. Limitations and explicit non-goals

- **Not a middleware.** No global request interception.
- **Not a validation framework.** Routes still bring their own Zod schemas.
- **Not an ownership/assignment generalization.** Resource-specific checks stay in the body.
- **Not applied to all 191 routes.** The pilot converts ≤3. Expansion needs separate approval (directive B5).
- **Not for webhooks/cron/internal workers.** Explicitly excluded (§6).

---

## 9. Next step

Proceed to **B2 — select ≤3 pilot routes** with rationale, then **B3 — implement** the handler and convert the pilots, then **B4 — regression verification** per the §5 contract matrix.

---

*End of API-1B handler design (B1).*
