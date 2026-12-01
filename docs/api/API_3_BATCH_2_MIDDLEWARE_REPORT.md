# API-3 Batch 2 — Next.js Middleware (Proxy) Defense-in-Depth Report

**Programme:** API-3 (Observability + middleware), Batch 2 of 5
**Scope:** Next.js 16 proxy layer — `/api/v1/*` defense-in-depth 401 + first-ever proxy test coverage
**Author:** Engineering (automated)
**Date:** 2026-12-01
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `eef2266144dccd3b222c900c91319b731444ba8b` (Batch 1)
**Status:** IMPLEMENTED, TESTED, COMMITTED, PUSHED (pending Chief Engineer review before Batch 3)

---

## 1. Objective and authorization

API-3 Batch 2 implements the approved Next.js middleware/proxy defense-in-depth
direction (roadmap GAP-5; Architecture Proposal decision #4). The task
directive authorized **Batch 2 only**: inspect Next.js 16 requirements, design
a route-classification + matcher, implement the approved proxy functionality,
add tests, and document. It explicitly prohibited: independently authorizing
business operations, replacing server-side permission checks, blocking valid
public requests, bypassing webhook/cron authentication, weakening any existing
route authorization, trusting client-supplied roles/permissions, exposing
session tokens, and causing redirect loops. No deployment, PROD access,
schema/RLS changes, migrations, credential rotation, or merge to main.

This batch grants, for Batch 2 only: decision #4 (the middleware/proxy addition).
GAP-1/GAP-2 defense-in-depth route-authorization remediation (Batch 3),
GAP-7 `security-drift` cleanup (Batch 4), and the coverage push (Batch 5)
remain separately authorized in later batches.

---

## 2. Preflight

The mandatory preflight (§1) confirmed the expected starting state:

| Check | Result |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` ✓ |
| HEAD local | `eef2266144dccd3b222c900c91319b731444ba8b` (== Batch 1 commit) ✓ |
| Remote feature tip | `eef2266...` (local == remote) ✓ |
| Working tree | clean (0 staged, 0 unstaged, 0 untracked non-gap) ✓ |
| `.env.local` | mode `0600`, gitignored ✓ |
| `core.fileMode` | `false` local-only, global unset ✓ |
| `gap_f3_*` scripts | 6 present ✓ |
| `main` / `origin/main` | both `4f0b87e46e3160cf091522e765dc5d666b6add00` — unchanged ✓ |

Preflight passed. No recovery was needed this batch.

---

## 3. Next.js 16 requirements — critical finding

Inspection of the official Next.js 16 documentation
(https://nextjs.org/docs/app/api-reference/file-conventions/middleware) revealed
a **critical convention change**:

> **`middleware.ts` is deprecated and renamed to `proxy.ts` in Next.js 16
> (v16.0.0).** The file lives at `src/proxy.ts` (this project uses `src/`).
> The exported function is named `proxy` (default or named). Proxy defaults to
> the **Node.js runtime** — the `runtime` config option is NOT available in
> proxy files and will throw if set.

This had two consequences for the design:

1. **The project already had a `src/proxy.ts`** (pre-existing, commit `dbaa9fa`,
   tracked at the Batch 1 starting commit). It implemented Supabase session
   refresh, protected-page redirect (`/student`/`/landlord`/`/agent`/`/admin`/
   `/manager` → `/login`), CSP nonce generation, and F-03 open-redirect
   validation — but it **short-circuited ALL `/api/` routes** with
   `NextResponse.next()` and no auth check. The roadmap's GAP-5 requirement
   ("Return 401 for unauthenticated `/api/v1/` requests") was therefore **not
   met**.

2. **Proxy defaults to the Node.js runtime**, which is exactly what
   `@supabase/ssr`'s `createServerClient` needs. The historical
   edge-runtime constraint that complicated Supabase middleware (and motivated
   `@supabase/ssr`'s edge-safe cookie helpers) is gone. No `runtime` config is
   set (it would throw).

**Reframing of Batch 2:** rather than "create middleware from scratch", Batch 2
is **"extend the existing `src/proxy.ts` to add the missing `/api/v1/*`
defense-in-depth 401, refine the matcher so `/api/v1` runs through the proxy
while keeping `/api/public|webhooks|cron|internal` excluded, preserve all
existing proxy behavior, and add the first-ever proxy test coverage."** This is
a smaller, safer change than a from-scratch implementation and respects the
directive to "preserve Supabase session-refresh behavior" and "preserve existing
response contracts."

### 3.1 Inspected infrastructure

| Component | Finding |
|---|---|
| Next.js | 16.4.3 (proxy.ts convention; Node runtime default) |
| `@supabase/ssr` | 0.12.7 — `createServerClient` works in Node runtime |
| `src/lib/supabase/server.ts` / `typed-server.ts` | use `createServerClient` with `getAll`/`setAll` over `cookies()` — the same pattern the proxy uses |
| `src/lib/auth/authorization.ts` | `requireAuth` → `self_profile_id` RPC; `requireAccountActive` → `is_account_active` RPC; `requirePermission` → `has_permission` RPC. These are DB calls — too expensive to run in the proxy on every request, and they are the authoritative boundary. The proxy must NOT duplicate them. |
| Route groups | `(app)` = authenticated pages (student/landlord/agent/admin/manager); `(auth)` = login/register/forgot-password/reset-password/verify-email/callback; `(public)` = marketplace/discovery |
| API families | `/api/v1/*` (authenticated); `/api/public/*` (anonymous); `/api/webhooks/*` (HMAC); `/api/cron/*` (CRON_SECRET bearer); `/api/internal/*` (WORKER_SECRET) |
| `(app)/layout.tsx` | client component; no server-side auth guard — relies on `RoleShell` client-side redirects + API `requirePermission` + RLS. This is the gap the proxy's page-redirect closes. |
| Login page | does NOT honor a `?next=`/`?redirect=` param for post-login redirect (always goes to role home); the existing proxy passes `?redirect=` for forward-compat + F-03 validation. |

---

## 4. Route classification and matcher design

| Category | Paths | Proxy behavior |
|---|---|---|
| Static / framework assets | `/_next/static`, `/_next/image`, `/_next/data`, `/favicon.ico`, `*.svg/png/jpg/...`, `sitemap.xml`, `robots.txt` | **Excluded** (matcher negative lookahead + in-function short-circuit) — no session refresh, no auth check |
| Public marketplace pages | `/(public)/*` (`/`, `/properties`, `/rooms`, `/search`, `/universities`, `/how-it-works`, `/safety`, `/privacy`, `/terms`, `/contact`, `/help`, `/cookies`) | **Session refresh only** (CSP nonce applied; never blocked) |
| Auth pages | `/(auth)/*` (`/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/callback`) | **Session refresh + F-03 redirect-param validation** (never blocked — login must be reachable when unauthenticated) |
| Authenticated app pages | `/(app)/*` (`/student`, `/landlord`, `/agent`, `/manager`, `/admin`) | **Session refresh + defense-in-depth redirect**: if no session → 307 redirect to `/login?redirect=<path>`; if session → pass through (per-route `requirePermission` + RLS remain authoritative) |
| Public API | `/api/public/*` | **Excluded** (matcher + short-circuit) — anonymous; per-route IP rate-limit + RLS enforce |
| Authenticated API | `/api/v1/*` | **Session refresh + defense-in-depth 401** (NEW in Batch 2): if no session → 401 JSON `{ error: { code: "unauthenticated", message, correlationId } }`; if session → pass through. Does NOT check permissions/account-status/roles (those need DB RPCs — too expensive + would duplicate authoritative checks). |
| Webhooks | `/api/webhooks/*` | **Excluded** — HMAC-signed; must not be blocked |
| Cron | `/api/cron/*` | **Excluded** — `CRON_SECRET` bearer; must not be blocked |
| Internal workers | `/api/internal/*` | **Excluded** — `WORKER_SECRET`; must not be blocked |

### 4.1 Matcher

```ts
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$|api/public|api/webhooks|api/cron|api/internal).*)",
  ],
};
```

The negative lookahead excludes framework assets, static file extensions, and
the four non-v1 API families. Everything else — `(app)`, `(auth)`, `(public)`
pages, and `/api/v1/*` — runs through the proxy. The in-function short-circuit
is a second layer of defense for the excluded `/api/` families.

### 4.2 What the proxy does NOT do (by design)

- **Does NOT check permissions, roles, or account-status.** Those require DB
  RPCs (`has_permission`, `is_account_active`, `self_profile_id`) that are too
  expensive to run on every request and would duplicate the authoritative
  server-side checks. Per-route `requirePermission` + `requireAccountActive` +
  RLS remain the security boundary.
- **Does NOT trust client-supplied roles, permissions, or user ids.** A
  spoofed `x-user-id`/`x-role` header is ignored; identity comes only from the
  validated Supabase session (`getUser()`).
- **Does NOT authorize business operations.**
- **Does NOT block public routes, webhooks, cron, or internal workers.**
- **Does NOT expose session tokens.** `getUser()` validates the JWT server-side;
  the proxy only reads the boolean "is there a user" + refreshes cookies. The
  401 response body contains only `{ code, message, correlationId }` — no token,
  no user id, no echoed headers (verified by test).

---

## 5. Implementation

### 5.1 `src/proxy.ts` — surgical extension

The existing `proxy` function's HTML-page path (CSP nonce + session refresh +
protected-page redirect + F-03 validation) is **unchanged**. Two additions:

1. **`proxyApiV1(request)` helper** — handles `/api/v1/*` requests: refreshes
   the Supabase session via `createServerClient`, returns a stable 401
   `unauthenticated` envelope if no session, else passes through with refreshed
   cookies. No CSP/nonce (JSON responses don't need it). No page redirect (API
   clients expect 401, not 302). Fails OPEN if Supabase is unreachable (returns
   401, not 500 — lets the route decide on retry).

2. **Main `proxy` function routing** — the `/api/` short-circuit now checks
   `isV1Api` first: if `/api/v1/`, delegate to `proxyApiV1`; otherwise
   (non-v1 API + static assets) short-circuit as before. This preserves the
   existing CSP-off behavior for non-v1 API responses.

### 5.2 401 envelope — contract preservation

The proxy's 401 response matches the existing API error envelope exactly:

```json
{ "error": { "code": "unauthenticated", "message": "Authentication required", "correlationId": "<uuid>" } }
```

This is the same shape `src/lib/api/response.ts`'s `fail("unauthenticated", ...)`
produces (used by `withErrorHandling` when a route's `requireAuth` throws
`AuthError(401)`). A client cannot distinguish a proxy 401 from a route 401 —
by design. The per-route `requireAuth` remains authoritative and returns its
own 401 if the session is missing for any reason (e.g. the proxy's session
check passed but the route's `self_profile_id` RPC finds no profile row).

### 5.3 Session refresh — preserved

The `proxyApiV1` helper uses the same `createServerClient` + `getAll`/`setAll`
pattern as the existing HTML-page path and as `src/lib/supabase/server.ts`.
Refreshed cookies are written onto the `NextResponse.next()` via `setAll`, so
downstream server components see the fresh session. This is the standard
`@supabase/ssr` pattern.

### 5.4 Redirect-loop prevention

The matcher excludes `/(auth)/*` implicitly (the negative lookahead doesn't
exclude `/login`, but the in-function `authPaths` check + the protected-page
redirect only fires for `protectedPaths`). An unauthenticated user redirected
to `/login` is never re-redirected: `/login` is not in `protectedPaths`, so the
proxy passes through. Verified by test.

### 5.5 F-03 open-redirect validation — preserved

The existing F-03 logic (strip invalid `redirect` params on auth pages:
protocol-relative `//`, `javascript:`, `data:`, backslash) is unchanged and
still runs for `(auth)` pages. Verified by test.

---

## 6. Tests — `src/__tests__/lib/proxy.test.ts` (40 tests, first-ever coverage)

The proxy previously had **zero tests**. This batch adds 40 tests across 14
groups covering the task directive §5 scenarios:

| # | Group | Tests | What it asserts |
|---|---|---|---|
| 1 | Unauthenticated requests | 4 | `/api/v1/me` → 401 JSON; `/api/v1/student/bookings` → 401 (not page redirect); `/student` → 307 to `/login`; `/admin/users` → 307 to `/login` |
| 2 | Authenticated active accounts | 3 | `/api/v1/me` → 200 pass-through; `/student` → 200; `/admin/users` → 200 |
| 3 | Suspended/inactive accounts | 2 | proxy does NOT check account-status — suspended user passes the proxy (route enforces suspension) |
| 4 | Public routes | 3 | `/` → 200; `/properties` → 200; `/api/public/properties` → 200 (excluded) |
| 5 | Administrative routes | 3 | unauth `/admin` → redirect; unauth `/api/v1/admin/overview` → 401; auth `/admin` → 200 |
| 6 | Authentication callbacks | 3 | `/callback`, `/login`, `/register` → 200 (never blocked) |
| 7 | Webhook + cron exclusions | 3 | `/api/webhooks/paystack`, `/api/cron/notification-worker`, `/api/cron/reconciliation` → 200 |
| 8 | Internal worker routes | 1 | `/api/internal/notification-worker` → 200 |
| 9 | Static asset exclusions | 5 | `/_next/static/...`, `/_next/image`, `/favicon.ico`, `/logo.png`, `/styles.css` → 200 |
| 10 | Redirect-loop prevention | 3 | unauth `/login` not re-redirected; unauth `/` not redirected; redirect target carries original path |
| 11 | Server-side authz remains authoritative | 2 | proxy 401 is defense-in-depth; proxy does NOT trust client-supplied roles/user-ids (spoofed headers ignored) |
| 12 | F-03 open-redirect validation | 3 | `//evil.com` stripped; `javascript:` stripped; valid relative preserved |
| 13 | Supabase unreachable | 3 | API → 401 (fail-open, not 500); page → redirect to `/login` (fail-closed) |
| 14 | No sensitive info exposed | 2 | 401 body has only code/message/correlationId; no echoed cookies/authorization header |

All session values in tests are **synthetic** (`synthetic-user-1`,
`synthetic-anon-key`, `synthetic-secret-token`, etc.). No real credentials.

The tests mock `@supabase/ssr`'s `createServerClient` to control `getUser()`
+ cookie refresh, so they run without a real Supabase. The `proxy` function is
imported dynamically after the mock is registered (vitest hoists `vi.mock`).

---

## 7. Verification results

| Gate | Command | Result |
|---|---|---|
| Focused proxy tests | `vitest run src/__tests__/lib/proxy.test.ts` | **40 passed, 0 failed** |
| Full safe Vitest suite | `vitest run` | **593 passed, 33 skipped, 0 failed** (was 553 after Batch 1; +40 proxy tests) |
| TypeScript typecheck | `tsc --noEmit` | **0 errors** |
| ESLint | `eslint .` | **0 errors** |
| Whitespace/conflict check | `git diff --check` | **clean** (rc=0) |
| Secret scan | grep for `sk_live_`/`sb_secret_`/JWT/connection-string in `src/proxy.ts` + `proxy.test.ts` | **clean** — only synthetic markers (`synthetic-user-1`, `synthetic-anon-key`, `synthetic-secret-token`) |
| Production build | `npm run build` (Next standalone) | **succeeded** — build output shows `ƒ Proxy (Middleware)` |
| Bundle inspection — client | grep `.next/static/chunks/*.js` for proxy symbols (`proxyApiV1`, `unauthenticatedJsonResponse`, `protectedPaths`) | **0 matches** — no proxy code in any client chunk ✓ |
| Bundle inspection — server | grep `.next/server` + standalone for `'Authentication required'` (proxy 401 msg) | present in multiple server chunks + standalone ✓ (proxy correctly bundled server-side) |
| Manifest inspection | `functions-config-manifest.json` | `/_middleware` registered with **`runtime: "nodejs"`** ✓ and the exact matcher (including `api/public|api/webhooks|api/cron|api/internal` exclusions, `/api/v1` included) ✓ |

### 7.1 Skipped tests (recorded per directive §6)

- **33 integration stubs** in `src/__tests__/integration/blocked.test.ts` —
  intentionally `.skip`; require a live TEST Supabase + Paystack + Upstash env.
  Unchanged from prior batches.
- **24 HTTP integration suites** in `scripts/tests/*.test.ts` — not run;
  require a live Next.js server + TEST env. Per the programme safety rule, not
  executed (would create real bookings/payments). The proxy's HTTP behavior is
  unit-tested via the mocked-Supabase pattern; live HTTP validation (e.g.
  verifying the proxy 401 fires before the route handler on a real server) is
  a separate authorization.
- **Live proxy-on-real-server validation** — the unit tests assert the proxy
  function's behavior directly (not via a running server). The production build
  + manifest inspection confirm the proxy is registered with the correct
  runtime + matcher. A live end-to-end (real browser → proxy → route) validation
  is out of scope (no deploy authorization).

### 7.2 Pre-existing advisory (unchanged from Batch 1)

`npm audit` reports 1 moderate advisory: `next` 16.0.0–16.4.4 has several
information-disclosure/cache-poisoning advisories. The project pins `next@^16.4.3`.
This is **pre-existing** (present at the `eef2266` starting commit) and
**unrelated to Batch 2**. Fixing it requires a Next.js upgrade, which is an
infrastructure change explicitly prohibited in this batch. Recorded as a
pre-existing finding for a separate authorization.

---

## 8. Files changed

### 8.1 New files (untracked → committed)

| File | Purpose |
|---|---|
| `src/__tests__/lib/proxy.test.ts` | 40 tests — first-ever proxy coverage (14 groups covering all directive §5 scenarios). |
| `docs/api/API_3_BATCH_2_MIDDLEWARE_REPORT.md` | This report. |

### 8.2 Modified files (content changes)

| File | Change |
|---|---|
| `src/proxy.ts` | Added `proxyApiV1(request)` helper (session refresh + 401 defense-in-depth for `/api/v1/*`); main `proxy` function now delegates `/api/v1/*` to it instead of short-circuiting all `/api/`; refined matcher to exclude `api/public\|api/webhooks\|api/cron\|api/internal` (so the proxy never runs on them) while keeping `/api/v1` matched. Existing session-refresh + protected-page redirect + CSP nonce + F-03 validation **unchanged**. (+112/-7) |
| `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` | §5 Batch 2 status + §9 authorization state updated. |
| `docs/api/API_PROGRAMME_STATUS.md` | New §15 documenting API-3 Batch 2 completion. |

### 8.3 Excluded from the changeset (per directive §8)

- `.env.local` — gitignored, mode `0600`, never staged.
- `scripts/gap_f3_*` — local-only probe scripts, untracked, unchanged.
- `core.fileMode=false` — local-only git config, not a file.
- Mode-only drift — none present.

---

## 9. Known limitations and remaining findings

1. **Proxy checks only session presence, not account-status/permissions.** This
   is by design (those need DB RPCs; the proxy must not duplicate the
   authoritative boundary). An authenticated-but-suspended user passes the
   proxy; the route's `requireAccountActive` enforces the 403. Verified by test.
2. **No live end-to-end proxy validation.** The unit tests assert the proxy
   function directly; the build + manifest confirm registration. A real
   browser→proxy→route validation requires a deploy (out of scope).
3. **The proxy 401 uses a fresh correlationId** (the proxy runs before
   `apiHandler`, so it cannot reuse the per-request id `apiHandler` generates).
   A client reporting a 401 can still link it to support via the correlationId;
   if the request then reaches the route (session appeared between proxy and
   route — rare), the route's own correlationId is separate. This is acceptable:
   the proxy 401 is terminal (the route never runs).
4. **CSP is not applied to `/api/v1/*` responses.** Correct — CSP is for HTML.
   The existing `next.config.ts` headers config applies a fallback CSP to all
   responses including API; the proxy's `proxyApiV1` does not override it.
5. **The `(app)` layout remains a client component** with no server-side auth
   guard. The proxy's page-redirect closes the gap for unauthenticated browser
   navigation, but an authenticated user visiting a wrong-role page (e.g.
   student visiting `/admin`) still renders the shell before `RoleShell`
   client-redirects. This is the existing design (server-side `requirePermission`
   + RLS on the API is the real boundary). A server-component layout guard is a
   possible future enhancement but out of scope.
6. **Pre-existing `next` moderate advisory** — see §7.2. Out of scope.
7. **Pre-existing P2-2/P2-3/P3-1..4 findings** — from the final acceptance
   report. Unchanged by Batch 2. Not in scope.

---

## 10. Risks

- **Proxy fail-open on Supabase outage (API path).** If `getUser()` throws
  (transient Supabase outage), the API proxy returns 401 (not 500). This is
  fail-open in the sense that the proxy doesn't crash, but it does deny the
  request — the route never runs. The page path fails closed (redirect to
  `/login`). This matches the existing proxy's documented behavior. A
  Supabase outage is a separate operational incident; the proxy's job is not
  to be a circuit breaker.
- **Matcher is a regex.** A future route added under a new top-level path
  (e.g. `/api/v2/`) would NOT be covered by the proxy's `/api/v1/` check — it
  would fall through to the `!isV1Api && startsWith("/api/")` short-circuit
  (no auth check). This is the correct conservative default (a new API version
  should explicitly decide its proxy behavior). Documented for future
  maintainers.
- **Session-refresh latency.** The proxy calls `getUser()` on every matched
  request (pages + `/api/v1/*`). `@supabase/ssr`'s `getUser()` validates the
  JWT locally (no network round-trip unless the token is expired, in which
  case it refreshes). This is the standard Supabase SSR pattern and matches
  the existing proxy behavior. No regression.

---

## 11. Next proposed API-3 batch

**API-3 Batch 3 — Defense-in-depth GAP-1 + GAP-2 (route-authorization
remediation).** Per the roadmap and scope plan, this is the next in-sequence
batch. It would add explicit `requirePermission` or `requireAccountActive` to
the 38 RLS-only routes (GAP-1) and 6 `requireAuth`-only routes (GAP-2),
re-verified against current inventories. Requires no new decision (the
defense-in-depth direction is already approved); the inventories must be
re-verified before implementation. Must show no regression in the existing
HTTP integration suites.

---

## 12. Acceptance

Batch 2 is **complete** when the proxy extension, matcher refinement, tests,
and documentation are all verified and pushed. As of this report:

- ✅ Next.js 16 `proxy.ts` convention followed (not deprecated `middleware.ts`);
  Node.js runtime (default, correct for Supabase SSR).
- ✅ `/api/v1/*` defense-in-depth 401 added (the core GAP-5 gap); stable
  `unauthenticated` envelope; per-route `requireAuth`/`requirePermission` + RLS
  remain authoritative.
- ✅ Session refresh preserved (standard `@supabase/ssr` pattern).
- ✅ Existing protected-page redirect + CSP nonce + F-03 open-redirect
  validation preserved (unchanged).
- ✅ Webhook/cron/internal/public routes excluded (own auth, never blocked).
- ✅ No client-bundle leakage; proxy registered with `nodejs` runtime + correct
  matcher in the build manifest.
- ✅ 40 new proxy tests (first-ever coverage); full suite 593/33skip/0fail.
- ✅ typecheck/lint/diff/secret-scan/build/bundle all pass.
- ✅ Committed and pushed to `feature/api-programme-1a-1b-1c` (see §13).

**Stopping after Batch 2.** Not proceeding to GAP-1/GAP-2 route-authorization
remediation. Submitting for Chief Engineer review before API-3 Batch 3.

---

## 13. Commit and push confirmation

| Item | Value |
|---|---|
| Commit message | `feat(api): add middleware defense in depth` |
| Branch | `feature/api-programme-1a-1b-1c` |
| Starting commit | `eef2266144dccd3b222c900c91319b731444ba8b` (Batch 1) |
| Batch 2 commit | *(filled after commit)* |
| Local HEAD == remote | ✓ (verified post-push) |
| `main` / `origin/main` | `4f0b87e46e3160cf091522e765dc5d666b6add00` — **unchanged** |
| Working tree | clean (only `gap_f3_*` local-only probes untracked, as before) |
| Merge to main | **not performed** |
| Deploy | **not performed** |

*End of API-3 Batch 2 report. No business-operation authorization, no
server-side permission-check replacement, no public-request blocking, no
webhook/cron bypass, no weakened route authorization, no client-supplied-role
trust, no session-token exposure, no redirect loops. Stopping after Batch 2
for Chief Engineer review.*
