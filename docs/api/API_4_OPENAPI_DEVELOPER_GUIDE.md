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
| `route-schemas.ts` | The route-local documentation schemas (re-declared copies of route-local Zod schemas, shared with the drift-sentinel test). |
| `routes.ts` | `registerOpenApiSlice()` — wires the documented routes into the registry. |
| `generate.ts` | `generateDocument()` — builds the OpenAPI 3.1 document from the registry. |
| `index.ts` | Public barrel. |

The generation script is `scripts/api/generate_openapi_spec.ts`. The generated
spec is committed at `docs/api/openapi.json`.

**Coverage (honest):** 9 operations across 7 source files are documented. The
total handler-route count is 191, so this batch documents ~4.7% of routes. The
`x-netlodge-coverage` extension in the spec records this.

---

## How to add a route to the spec

### 1. Add the route-local schema copy (if the route has one)

If the route validates input with a route-local Zod schema (the common case —
most routes declare `const createSchema = z.object({...}).strict()`), add a
documentation copy to `src/lib/api/openapi/route-schemas.ts`, annotated with
`@source`:

```ts
/** @source src/app/api/v1/student/reviews/route.ts:NN-MM (createSchema) */
export const reviewCreateSchema = z
  .object({ booking_id: uuidSchema, rating: z.number().int().min(1).max(5), ... })
  .strict();
```

If the route uses a **shared** schema (`uuidSchema`, `paginationQuerySchema`,
`searchSchema`, `koboAmount`, etc.), import it directly — no copy needed, and
zero drift is possible.

### 2. Add a `registerRoute(...)` call in `src/lib/api/openapi/routes.ts`

```ts
registerRoute({
  sourceFile: "src/app/api/v1/student/reviews/route.ts",
  method: "post",
  path: "/api/v1/student/reviews",
  summary: "Submit a review for a completed booking.",
  description: "…explain the route, the RPC it calls, the authz, and any quirks…",
  auth: { kind: "session", permission: "student.reviews.submit", accountActive: true },
  bodySchema: reviewCreateSchema,            // from route-schemas.ts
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

### 3. Update the drift-sentinel test

If you added a route-local schema copy, add a parallel "actual" block in
`src/__tests__/lib/api/openapi/routes.test.ts` so the test asserts the copy
matches the route's real schema. If the schema is shared (imported), no test
entry is needed — shared schemas cannot drift.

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

- **Do not modify runtime route files** to export their schemas. The directive
  forbids changing runtime route behaviour. Re-declare schemas in
  `route-schemas.ts` instead, guarded by the drift-sentinel test.
- **Do not invent contracts.** The `auth`, `permission`, `errorCodes`, and
  schema fields must match the route's actual implementation. Read the route
  handler before registering.
- **Do not add OpenAPI scopes.** NetLodge has no OAuth2 layer. Permission codes
  go in the `x-netlodge-permission` vendor extension.
- **No secrets in examples.** The generator test scans the spec for
  credential-shaped strings. Use only SYNTHETIC examples (or none — the
  generator emits schemas, not examples, by default).
- **Coverage must be honest.** The `x-netlodge-coverage` extension records the
  real operation count. Do not inflate it.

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
- **Drift-sentinel test fails** — the route's local schema changed. Update the
  "actual" block in `routes.test.ts` AND the copy in `route-schemas.ts` to match.
