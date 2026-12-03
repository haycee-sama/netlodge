# API-4-2 — Static API Documentation Site

**Phase:** API-4 (Batch API-4-2)
**Date:** 2026-12-03
**Status:** Active. NetLodge ships a static, self-contained API reference site
generated from the accepted OpenAPI 3.1 specification. This guide explains how
it is built, served, and kept in sync, and records the source-verified contract
claims embedded in the reference.

---

## 1. Selected technology and rationale

**Renderer:** [`@scalar/api-reference`](https://github.com/scalar/scalar)
v1.25.111 (MIT), loaded from a **vendored** bundle — not a runtime CDN.

**Approach:** a single static HTML page (`public/api-docs/index.html`) with the
canonical OpenAPI spec inlined as the Scalar mount source and the Scalar bundle
served from the same origin under `public/api-docs/`. The build derives the
inlined spec from `docs/api/openapi.json` (the canonical contract, never
modified) and injects two pieces of pure documentation metadata into the
inlined copy only: the contract guide into `info.description` and stable
`operationId`s (Scalar builds operation anchors from these and crashes when
absent). The canonical file remains the single source of truth.

### Why Scalar (vendored) over the alternatives

| Option | Verdict |
|---|---|
| **Scalar — vendored bundle** (chosen) | MIT; one HTML file + one JS file; the canonical spec is the single source of truth (the inlined copy is a deterministic function of it); no runtime network dependency; no external account or credential; byte-reproducible; integrity-tracked via a pinned manifest. Simplest secure static approach. |
| Scalar — runtime CDN (`cdn.jsdelivr.net`) | Rejected: introduces a runtime network fetch + a third-party trust dependency at view time; the directive requires the site to build and serve without exposing runtime configuration, and a CDN fetch is the opposite of self-contained. |
| Scalar CLI (`@scalar/cli`) | Rejected: oriented toward the Scalar-hosted registry/publishing flow (external account); no clean "build single static HTML" subcommand in v2.x; would add an unapproved runtime dependency. |
| Stoplight / Redocly CLI (`@redocly/cli build-docs`) | Rejected: heavier CLI dependency, larger output, oriented toward multi-page site builds; more moving parts than the single-page static requirement needs. |
| Hand-rolled HTML | Rejected: would re-implement OpenAPI rendering (security + maintenance burden) and risk drift from the spec. |

The choice keeps the dependency surface to **zero new runtime packages**: the
Scalar bundle is a static asset committed to the repo, and the only build-time
tool is `tsx`, which the OpenAPI generator already uses.

---

## 2. Files added or changed

| File | Role | New/changed |
|---|---|---|
| `scripts/api/build_api_docs.ts` | Generator: reads `docs/api/openapi.json`, verifies the vendored bundle against its manifest, inlines the spec as the Scalar mount source (with the contract guide in `info.description` and stable `operationId`s injected into the inlined copy only), scans for secrets without printing matched bytes, and writes `public/api-docs/index.html` + the vendored bundle copy. Supports `--check` for CI drift detection. | New (remediation: corrected mount contract) |
| `vendor/scalar/manifest.json` | Pinned version, license, source URL, sha384 (hex + base64) of the vendored bundle. | New |
| `vendor/scalar/api-reference-1.25.111.js` | The vendored `@scalar/api-reference` standalone bundle (v1.25.111, MIT, ~2.7 MB). | New |
| `public/api-docs/index.html` | Generated static reference page (spec inlined as the Scalar `<script id="api-reference">` mount source, contract guide in `info.description`). | New (generated, committed) |
| `public/api-docs/api-reference-1.25.111.js` | Copy of the vendored bundle, served from the same origin as the page. | New (generated, committed) |
| `src/__tests__/lib/api/openapi/build-api-docs.test.ts` | Tests: drift, inlined-spec identity + injected operationIds, vendor SRI, secret absence, contract-section presence (incl. corrected auth/cron claims), determinism, secret-scan effectiveness + no-bytes-leak. | New (remediation: updated for verified mount) |
| `playwright.config.ts` | Playwright config for the docs browser regression test (spawns the static server). | New (remediation) |
| `e2e/api-docs-render.spec.ts` | Browser regression test: asserts Scalar mounts and renders the reference in real Chromium (guard against the rejected-batch failure class). | New (remediation) |
| `e2e/_static_server.mjs` | Dependency-free static server hosting `public/api-docs/` for the render test. | New (remediation) |
| `docs/api/API_4_2_DOCUMENTATION_SITE.md` | This guide. | New (remediation: corrected C1/C2/C8 claims) |
| `package.json` | Added `api:spec`, `api:docs`, `api:docs:check` scripts. | Changed |

No route handlers, business logic, authorization, database, migrations, RLS,
RPCs, grants, roles, payment/booking/refund/payout/webhook/cron/worker code, or
production deployment settings were touched. No new runtime dependencies were
added (the `@scalar/cli` package installed during evaluation was removed; the
renderer is vendored, not depended upon).

---

## 3. Build, serve, and validate

### Build (regenerate the site from the canonical spec)

```bash
npx tsx scripts/api/build_api_docs.ts
# or
bun run api:docs
```

The generator:
1. Loads `docs/api/openapi.json` and asserts it is OpenAPI 3.1.0.
2. Verifies the vendored Scalar bundle's sha384 against `vendor/scalar/manifest.json` (fail-closed on mismatch or missing file).
3. Inlines the spec **verbatim** (raw file text) into the HTML.
4. Embeds the source-verified contract guide as Scalar's `x-introduction`.
5. Scans the spec and the generated HTML for credential-shaped strings; aborts non-zero if any are found.
6. Writes `public/api-docs/index.html` and copies the vendored bundle to `public/api-docs/`.

### Validate (drift check — for CI / pre-commit)

```bash
npx tsx scripts/api/build_api_docs.ts --check
# or
bun run api:docs:check
```

Exits `0` only if the committed `public/api-docs/index.html` is byte-identical
to what the generator would produce from the current `docs/api/openapi.json`.
Exits non-zero (with the diffing sha256 prefixes) otherwise. Run this in CI
after `api:spec` to guarantee the rendered reference never lags the spec.

### Serve

The site is a static asset under `public/api-docs/`. With the Next.js app
running, visit **`/api-docs/`**. For a standalone preview:

```bash
npx serve public/api-docs
```

### Reproducibility

Two runs over the same spec produce byte-identical output (verified by the
`the generator is byte-deterministic across runs` test). The spec is inlined
verbatim (no re-serialization), the HTML template is fixed, and no timestamps
or environment values are embedded.

---

## 4. Keeping the reference synchronized with the spec

The contract is **`docs/api/openapi.json`**, generated by
`scripts/api/generate_openapi_spec.ts` (API-4-1). The documentation site is a
**pure consumer** of that file. The workflow is:

1. Add/modify a route registration in `src/lib/api/openapi/routes.ts`.
2. Regenerate the spec: `bun run api:spec` (writes `docs/api/openapi.json`).
3. Regenerate the docs site: `bun run api:docs` (re-inlines the spec).
4. Commit `docs/api/openapi.json`, `public/api-docs/index.html` together.

CI should run `bun run api:docs:check` so a regenerated spec that wasn't
followed by a docs rebuild fails the build. The test
`committed index.html is in sync with the canonical spec` enforces the same
invariant in the Vitest suite.

---

## 5. Documentation topics covered (and their source citations)

Every behavioral claim in the embedded contract guide is source-verified
against the runtime code. The investigation was conducted read-only; no claims
are invented. Citations are summarized below (file:line in the NetLodge repo).

### Authentication & sessions
- Supabase SSR cookie sessions; identity derived server-side via
  `supabase.auth.getUser()`. — `src/lib/supabase/server.ts:11-35`,
  `src/lib/auth/authorization.ts:47-62`.
- **Enforcement is handler-level.** Every `/api/v1/*` route is wrapped by
  `apiHandler`, which calls `requireAuth()` (resolving session → profile) and,
  for permission-gated routes, `requirePermission(code)` before the handler
  body. A missing/invalid session returns `401 { error: { code:
  "unauthenticated", message: "Authentication required", correlationId } }`.
  — `src/lib/api/handler.ts:99-130`, `src/lib/auth/authorization.ts:47-62`,
  `src/lib/api/response.ts:86-105`.
- `src/proxy.ts` is present in the repository but is **NOT registered as
  Next.js middleware** (no `middleware.ts`; the build middleware manifest is
  empty), so it does not run in production. Do not rely on it as an auth
  boundary. If `supabase.auth.getUser()` cannot reach Supabase, the handler
  surfaces it as an authentication failure — there is no fail-open path. —
  verified: `find . -name middleware.ts` (none); `.next/server/middleware-manifest.json` is `{ middleware:{}, sortedMiddleware:[], functions:{} }`.
- OpenAPI `SessionCookie` scheme. — `src/lib/api/openapi/security.ts:58-68`.

### Authorization & permissions
- PBAC via the SQL `has_permission(p_user, p_permission)` RPC, enforced by the
  `apiHandler` wrapper. Permission codes are dotted lowercase strings (e.g.
  `student.bookings.create`). — `src/lib/api/handler.ts:124-130`,
  `src/lib/auth/authorization.ts:99-112`.
- **Permission-denial code is route-dependent.** The default `apiHandler` 403
  from `requirePermission` maps to `code: "unauthorized"`. Some routes remap
  the RPC message to `code: "missing_permission"` (e.g. bookings, refunds,
  roles). Treat `unauthorized` (403) as the generic denial code and
  `missing_permission` (403) as a route-specific variant. —
  `src/lib/api/response.ts:88-99`, `src/lib/api/errors.ts:14,19`,
  `src/app/api/v1/student/bookings/route.ts:217`.
- Account-state checks precede the permission check. —
  `src/lib/auth/authorization.ts:81-91`.

### Response envelope
- Success: `{ data }` with optional `{ meta: { pagination: { page, perPage,
  total } } }`. — `src/lib/api/errors.ts:41-47`, `src/lib/api/response.ts:24-35`.
- Error: `{ error: { code, message, correlationId?, details? } }`. —
  `src/lib/api/errors.ts:32-39`. `not_found` returns `"Resource not
  available"` to avoid leaking existence. — `src/lib/api/response.ts:48-51`.
- The full error-code enum is derived from `API_ERROR_CODES`. —
  `src/lib/api/errors.ts:8-28`.

### Pagination
- Query: `page` (int ≥ 1, default 1), `perPage` (int 1–100, default 20), legacy
  `per_page` alias. Values > 100 are rejected (not clamped). —
  `src/lib/api/validation.ts:30-34`.
- Response: `meta.pagination = { page, perPage, total }` (camelCase `perPage`).
  — `src/lib/api/errors.ts:44`, `src/app/api/v1/student/bookings/route.ts:123`.

### Idempotency — **NOT a global guarantee**
- There is no framework-level `Idempotency-Key` middleware. The header is
  honored on exactly **one** endpoint: `POST /api/v1/student/bookings`, where
  the key + request hash are passed to the `create_booking` RPC. —
  `src/app/api/v1/student/bookings/route.ts:165-217`.
- Other de-duplication (Paystack webhook events, payment attempts) is enforced
  internally via database unique constraints, not a client header. —
  `src/app/api/webhooks/paystack/route.ts:107-155`.

### Rate limiting
- `@upstash/ratelimit` + Upstash Redis, sliding 1-minute window. —
  `src/lib/api/rate-limit.ts:39-132`.
- Tiers: `mutation` (10/min, fail-closed → 503), `read` (60/min, fail-open),
  `expensive_read` (10/min, fail-open), `public_read` (120/min per-IP,
  fail-open). — `src/lib/api/rate-limit.ts:14-27, 150-198`.
- On limit exceeded: `429 { error: { code: "rate_limited" } }` + `retry-after`.
- **Known inconsistency (documented, not fixed):** the rate-limit `429`/`503`
  bodies omit `correlationId` (the canonical error envelope includes it).

### Webhook authentication (Paystack)
- Raw body read; `x-paystack-signature` header required; HMAC-SHA512 over the
  raw body with `PAYSTACK_SECRET_KEY`; `timingSafeEqual` comparison. —
  `src/app/api/webhooks/paystack/route.ts:42-92`,
  `src/lib/paystack/server.ts:220-239`.
- `charge.success` is independently re-verified via `verifyTransaction` before
  any state transition. — `src/app/api/webhooks/paystack/route.ts:270`.
- De-duplication via `UNIQUE(event_type, reference)` on `webhook_events`. —
  `src/app/api/webhooks/paystack/route.ts:107-155`.
- `PAYSTACK_SECRET_KEY` is the same secret used for outbound Paystack calls;
  it must never appear in client code or docs.

### Cron & internal route restrictions
- Cron routes (`/api/cron/*`) protected by a shared `CRON_SECRET`, sent via
  `x-vercel-cron-auth` or `Authorization: Bearer <secret>`; an invalid token
  → 401. **Missing-`CRON_SECRET` behavior is route-dependent:**
  `/api/cron/notification-worker` → 503 (server misconfigured),
  `/api/cron/reconciliation` → 401 (it does not distinguish missing from
  invalid). — `src/app/api/cron/notification-worker/route.ts:42-62`,
  `src/app/api/cron/reconciliation/route.ts:37-47`.
- `/api/cron/reconciliation` is registered as an OpenAPI path (with the
  `CronBearer` scheme) so its contract is discoverable, but it is NOT a
  consumer API — it is callable only by the cron scheduler with
  `CRON_SECRET`. Its presence in the reference is a contract-visibility
  choice, not publication as a public endpoint. —
  `docs/api/openapi.json` (paths + securitySchemes).
- Internal worker (`/api/internal/notification-worker`) protected by a
  **separate** `WORKER_SECRET` via the `x-worker-secret` header. —
  `src/app/api/internal/notification-worker/route.ts:70-83`.
- `/api/health` is a liveness probe (no session, no business logic). Both
  `/api/health` and `/api/internal/notification-worker` are excluded from the
  coverage denominator. — `src/lib/api/openapi/inventory.ts:64-75`.

---

## 6. Security posture

- **No secrets / env values in output.** The generator scans the spec and the
  generated HTML for credential-shaped patterns (`sk_live_`/`sk_test_`,
  `Bearer …`, Supabase service-role JWTs, postgres connection strings, AWS key
  IDs, `process.env`/`${VAR}` residue) and aborts non-zero on any match. The
  test `the generator exits non-zero when the spec contains a secret` proves
  the scan is effective.
- **No runtime network dependency.** The Scalar bundle is vendored and served
  from the same origin; the page makes no external requests at view time.
- **Integrity-tracked renderer.** The vendored bundle's sha384 is recorded in
  `vendor/scalar/manifest.json` and re-verified on every build (fail-closed on
  mismatch). The `<script>` tag carries a Subresource Integrity attribute.
- **No new runtime dependencies.** The renderer is a static asset, not an
  `npm` dependency; `tsx` (already used by the spec generator) is the only
  build-time tool.
- **No index by search engines.** The page carries `<meta name="robots"
  content="noindex, nofollow">`.

---

## 7. Undocumented or unresolved contract gaps

Reported honestly, not papered over:

1. **Idempotency is route-scoped, not global.** Only `POST
   /api/v1/student/bookings` honors `Idempotency-Key`. The guide states this
   explicitly so consumers do not assume a global guarantee.
2. **Rate-limit error bodies omit `correlationId`.** A pre-existing runtime
   inconsistency between `src/lib/api/rate-limit.ts` and the canonical error
   envelope. Documented as-is; fixing it is out of API-4-2 scope (would touch
   runtime code).
3. **Partial spec coverage.** Only 9 operations across 7 paths are registered
   in this release (see `x-netlodge-coverage` in the spec for the exact
   numerator/denominator). The guide warns consumers not to infer route
   absence from doc absence.
4. **`PAYSTACK_SECRET_KEY` is dual-purpose.** The same secret verifies inbound
   webhooks (HMAC) and authorizes outbound Paystack API calls (Bearer). This
   is documented so operators understand the blast radius of a leak; it is not
   changed by API-4-2.
5. **No OAuth2 / token-grant flow.** NetLodge has none. The only security
   schemes are `SessionCookie`, `PaystackWebhookSignature`, and `CronBearer`.

---

## 8. Upgrading the vendored Scalar bundle

1. Download the new `standalone.js` from the pinned CDN path for the target
   version.
2. Update `vendor/scalar/manifest.json`: `version`, `source` URL, `bundleFile`
   (rename to include the new version), and recompute both `sha384Hex` and
   `integrity` (base64).
3. Replace `vendor/scalar/api-reference-<ver>.js`.
4. Run `bun run api:docs` (the generator will re-verify the hash and rewrite
   `public/api-docs/`).
5. Commit the manifest, both bundle files, and the regenerated `public/api-docs/`.

The build's fail-closed hash check prevents a silent swap or truncation.
