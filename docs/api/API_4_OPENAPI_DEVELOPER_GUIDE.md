# API-4 OpenAPI Spec — Developer Guide

**Phase:** API-4 (Batch API-4-1)
**Date:** 2026-12-03
**Status:** Active. NetLodge's OpenAPI 3.1 specification is generated from Zod
schemas via the registry pattern. This guide explains how to add a route to the
spec and regenerate it.

---

## What exists (Batch API-4-1)

The OpenAPI toolchain lives under `src/lib/api/openapi/`:

| File | Role |
|---|---|
| `extend.ts` | Applies `extendZodWithOpenApi(z)` once (side-effect entry point). Imported by every other module. |
| `security.ts` | The three security schemes (`SessionCookie`, `PaystackWebhookSignature`, `CronBearer`) describing the existing auth model. |
| `responses.ts` | The reusable envelope components (`ApiSuccessBody`, `ApiErrorBody`, `ApiError`, `ResponseMeta`, `PaginationMeta`) + the `errorResponsesFor()` helper built from the runtime `API_ERROR_CODES` table. |
| `registry.ts` | The typed `registerRoute()` API + the `OpenAPIRegistry` singleton. Enforces that every response schema carries a `.openapi("Name")` ref id. |
| `route-schemas.ts` | Re-exports the route-local schemas from the single source of truth (`@/lib/api/route-schemas`). Both the runtime routes and the OpenAPI registry import the SAME Zod objects, so the spec and runtime validation cannot drift. |
| `inventory.ts` | Computes the coverage denominator at generation time by walking `src/app/api/**` and excluding the documented infrastructure routes. |
| `routes.ts` | `registerOpenApiSlice()` — wires the documented routes into the registry. |
| `generate.ts` | `generateDocument()` — builds the OpenAPI 3.1 document from the registry. |
| `index.ts` | Public barrel. |

The generation script is `scripts/api/generate_openapi_spec.ts`. The generated
spec is committed at `docs/api/openapi.json`.

**Coverage (honest, computed):** 9 registered HTTP operations across 7 distinct
OpenAPI paths and 7 source files are documented. The denominator
(`businessApiRouteCount`) is computed at generation time as every `route.ts`
under `src/app/api/**` minus two documented infrastructure exclusions
(`/api/health` and `/api/internal/notification-worker`). The `x-netlodge-coverage`
extension in the spec records the full breakdown.

---

## How to add a route to the spec

### 1. Move the route-local schema into the single source of truth

If the route validates input with a route-local Zod schema (the common case —
most routes declare `const createSchema = z.object({...}).strict()`), move
that schema into `src/lib/api/route-schemas.ts` and import it from BOTH the
route handler and the OpenAPI registry. This is the single source of truth:
the runtime route and the spec receive the exact same Zod object reference,
so they cannot drift apart.

```ts
// src/lib/api/route-schemas.ts
export const reviewCreateSchema = z
  .object({ booking_id: uuidSchema, rating: z.number().int().min(1).max(5), ... })
  .strict();

// src/app/api/v1/student/reviews/route.ts
import { reviewCreateSchema as createSchema } from "@/lib/api/route-schemas";
// ... use createSchema.safeParse(body) as before ...
// Re-export under a stable name so the identity regression test can verify it.
export { createSchema as _openapi_reviewCreateSchema };
```

If the route uses a **shared** schema (`uuidSchema`, `paginationQuerySchema`,
`searchSchema`, `koboAmount`, etc.), import it directly in both places — no
copy needed, and zero drift is possible.

### 2. Add a `registerRoute(...)` call in `src/lib/api/openapi/routes.ts`

```ts
import { reviewCreateSchema } from "./route-schemas";  // re-exports the single source
registerRoute({
  sourceFile: "src/app/api/v1/student/reviews/route.ts",
  method: "post",
  path: "/api/v1/student/reviews",
  summary: "Submit a review for a completed booking.",
  description: "…explain the route, the RPC it calls, the authz, and any quirks…",
  auth: { kind: "session", permission: "student.reviews.submit", accountActive: true },
  bodySchema: reviewCreateSchema,            // the SAME object the route uses
  responseSchema: reviewResponseSchema.openapi("ReviewData"),  // MUST carry a ref id
  successStatus: 201,
  successDescription: "The created review.",
  rateLimitTier: "mutation",
  errorCodes: [API_ERROR_CODES.VALIDATION_FAILED, API_ERROR_CODES.NOT_FOUND, ...],
});
```

**Required fields:**
- `sourceFile` — the real route handler file (for provenance + coverage).
- `method`, `path` — use `{param}` for path params (e.g. `/api/v1/admin/finance/refunds/{id}/approve`).
- `auth` — one of `session` (with optional `permission`/`mfaForRootAdmin`), `webhook-hmac`, `cron-bearer`, `none`.
- `responseSchema` — a Zod schema that **must** carry a `.openapi("ComponentName")` ref id. The registry throws if it doesn't.
- `errorCodes` — the `ApiErrorCode` values the route can emit (from the route's `fail(...)` calls).

**Optional fields:** `bodySchema`, `querySchema`, `paramsSchema`, `successStatus` (200 default), `requestHeaders`, `rateLimitTier`.

### 3. Add an identity assertion to the drift test

If you moved a route-local schema into `@/lib/api/route-schemas`, add an
identity assertion in `src/__tests__/lib/api/openapi/routes.test.ts` proving
the route's re-exported schema is the exact same object reference the OpenAPI
registry receives (`expect(routeModule._openapi_X).toBe(canonicalX)`). Shared
schemas (imported from `@/lib/api/validation`) need no test entry — they
cannot drift.

### 4. Regenerate the spec

```bash
npx tsx scripts/api/generate_openapi_spec.ts
```

The script:
1. Registers the slice.
2. Generates the document.
3. Structurally validates it (version, paths, responses, security, no dangling `$ref`s).
4. Asserts the error-code enum matches the runtime `API_ERROR_CODES` table.
5. Writes `docs/api/openapi.json` with sorted keys + 2-space indent (deterministic).

### 5. Run the tests

```bash
npx vitest run src/__tests__/lib/api/openapi/
```

The generator test asserts the committed `openapi.json` matches the generated
document, so if you forget to regenerate, the test fails.

---

## Constraints (from the API-4 directive)

- **Single source of truth for schemas.** Route-local Zod schemas live in
  `@/lib/api/route-schemas` and are imported by BOTH the runtime route
  handler AND the OpenAPI registry. Never re-declare a documentation copy —
  the identity regression test (`routes.test.ts`) asserts the route and the
  registry receive the exact same object reference.
- **Do not invent contracts.** The `auth`, `permission`, `errorCodes`, and
  schema fields must match the route's actual implementation. Read the route
  handler before registering.
- **Do not add OpenAPI scopes.** NetLodge has no OAuth2 layer. Permission codes
  go in the `x-netlodge-permission` vendor extension.
- **No secrets in examples.** The generator test scans the spec for
  credential-shaped strings. Use only SYNTHETIC examples (or none — the
  generator emits schemas, not examples, by default).
- **Coverage must be honest and computed.** The `x-netlodge-coverage` extension
  computes the denominator at generation time from the route-handler inventory.
  Do not inflate it, and do not hardcode it.

---

## Architecture decisions (recorded)

1. **Registry pattern, not full route rewrite.** Routes register themselves via
   `registerRoute()` rather than being introspected. This is incremental: each
   batch adds routes without touching the others. (Approved by Chief Engineer,
   2026-12-03.)
2. **`@asteasolutions/zod-to-openapi` v9.1.0** (MIT, Zod 4 peer) as the
   generator. (Approved, subject to compatibility/licence/security verification
   — all verified: peer `zod ^4.0.0`, installed zod 4.6.7, MIT, 6.86M weekly
   downloads, single transitive dep `openapi3-ts`, no new audit advisories.)
3. **Dev-dependency only.** The library is build-time; it never ships to the
   runtime bundle. Route handlers are never imported by the generator.
4. **Error codes derived from runtime.** The `ApiError.code` enum is built from
   `API_ERROR_CODES` (errors.ts), not re-declared — the spec can never list a
   code the server doesn't emit.
5. **Three security schemes, no OAuth2.** Matching the existing auth model
   (session cookie, Paystack HMAC, cron bearer).

---

## Troubleshooting

- **`responseSchema must carry a .openapi("ComponentName") ref id`** — your
  response schema needs `.openapi("Name")` chained on it. For array responses,
  wrap: `z.array(itemSchema).openapi("ItemsList")`.
- **`dangling refs`** — a `$ref` targets a component that isn't registered.
  Usually means the response schema's `.openapi("Name")` doesn't match the name
  the registry expects. The registry derives the name from `getRefId()`.
- **`error-code drift`** — the spec's `ApiError.code` enum doesn't match
  `API_ERROR_CODES`. This is intentional friction: if you add a code to
  `errors.ts`, regenerate the spec so the enum updates.
- **Identity regression test fails** — a route's schema is no longer the same
  object reference the OpenAPI registry receives. This happens if someone
  re-introduces a local schema copy (`const createSchema = z.object(...)`) in
  a route instead of importing from `@/lib/api/route-schemas`. Fix it by
  importing the shared schema (and re-exporting it under the `_openapi_*`
  name) so the route and the registry share one definition.
- **`route inventory: API directory not found`** — the generator was run from
  outside the repo root, so the `src/app/api/**` walk failed. Re-run from the
  repo root. The inventory fails loudly rather than emitting a `0` denominator.
