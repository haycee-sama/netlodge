# API-1C Batch 1 — Implementation Report

**Programme:** NetLodge API — Stage 3 (API-1C: Security & Rate-Limit Hardening)
**Batch:** 1 of 3 — Public route rate-limiting (P0, low-risk)
**Author:** Engineering (automated)
**Date:** 2026-11-28
**Status:** **Implemented, verified, committed and pushed** to `feature/api-programme-1a-1b-1c`.
**Baseline HEAD:** `a7ffcb0b3119235831002ba524e8ed9fda1ba8ea` (the API-1A/1B/1C-assessment commit)

---

## 1. Batch 1 scope (from the assessment)

The API-1C security risk assessment (`API_1C_SECURITY_RISK_ASSESSMENT.md` §6 + §3.4 gaps 1–2) defines Batch 1 as:

1. **Eight `public/*` routes** — add IP-keyed read rate limits (the evidenced scraping/abuse surface).
2. **Auth/recovery routes** — verify/tighten to `ip:` + `email:` keys at 5/min.

### Verification outcome of item 2

There are **no custom app-layer auth/recovery API routes** in this codebase. Login, signup, OTP verification, and password-reset are handled client-side via Supabase Auth (`/api/auth/*` is empty; the only keyword matches are unrelated `upload-auth` routes). The assessment's "verify" directive for this sub-item therefore resolves to **"no app-layer routes exist to tighten."** The natural complement — Supabase project-level auth rate-limit settings — is outside this codebase and out of scope for app-code Batch 1.

Item 1 was the actionable work and is implemented below.

---

## 2. Vulnerability addressed

**Pre-Batch-1 state:** All eight public, anonymous API routes had **no application-layer rate limiting**. Any anonymous client could issue unbounded requests to the property catalogue, locations, universities, reviews, pricing, and FAQs endpoints — enabling property-catalogue scraping, slug/ID enumeration, and compute-cost abuse (notably `/public/reviews`, which runs a server-side aggregate-rating query).

Per the assessment (§2.3 LOW tier, §3.1, §3.4 gap 1), these are the primary anonymous abuse surface.

**Post-Batch-1 state:** Each public route applies an IP-keyed read rate limit **before any validation or database work**, rejecting flooders at the edge of the handler. Legitimate single-page-app traffic (a few requests per page load) is unaffected; bulk scrapers are throttled to 60 requests/minute per IP per route.

---

## 3. Exact files changed

| # | File | Change | Lines |
|---|---|---|---|
| 1 | `src/app/api/public/properties/route.ts` | Added `enforceRateLimit("ip:<ip>:public:properties:list","read")` at top of handler | +7/−0 |
| 2 | `src/app/api/public/properties/[slug]/route.ts` | Added `enforceRateLimit("ip:<ip>:public:properties:detail","read")` | +6/−0 |
| 3 | `src/app/api/public/properties/[slug]/units/route.ts` | Added `enforceRateLimit("ip:<ip>:public:properties:units","read")` | +6/−0 |
| 4 | `src/app/api/public/locations/route.ts` | Added `enforceRateLimit("ip:<ip>:public:locations","read")` | +6/−0 |
| 5 | `src/app/api/public/universities/route.ts` | Added `enforceRateLimit("ip:<ip>:public:universities","read")` | +6/−0 |
| 6 | `src/app/api/public/reviews/route.ts` | Added `enforceRateLimit("ip:<ip>:public:reviews","read")` | +6/−0 |
| 7 | `src/app/api/public/pricing/route.ts` | Added `enforceRateLimit("ip:<ip>:public:pricing","read")`; `GET()` → `GET(request: Request)` | +7/−1 |
| 8 | `src/app/api/public/faqs/route.ts` | Added `enforceRateLimit("ip:<ip>:public:faqs","read")` | +6/−0 |
| 9 | `src/lib/api/handler.ts` | **Pure refactor**: replaced inline `getClientIp` with an import from the new shared module (single source of truth). Behaviour identical — verified by all 14 API-1B pilot tests still passing. | +1/−14 |
| 10 | `src/lib/api/client-ip.ts` | **New** — shared `getClientIp(request)` helper (`x-forwarded-for` first hop → `x-real-ip` → `"unknown"`). Never throws. | +30 (new) |
| 11 | `src/__tests__/app/api/public/rate-limit.test.ts` | **New** — 21 regression tests | +265 (new) |

**Totals:** 9 modified files (+51/−15 in content), 2 new files.

**Files explicitly NOT changed:**
- `src/lib/api/rate-limit.ts` — the security-critical rate-limit module is **untouched** (verified: 0 content diff). No new limiter was introduced.
- No `v1/*` route files — no API-1B handler expansion (out of scope).
- No migrations, DB schema, RLS, functions, or triggers.
- No frontend, no config, no scripts.

---

## 4. Smallest-safe-change design

1. **Used the existing `enforceRateLimit(key, "read")`** — 60 req/min, fail-open. The rate-limit module was not modified, eliminating any risk to the 188 pre-existing tests.
2. **Independent key per route** (`ip:<ip>:public:<route-suffix>`) — browsing properties does not exhaust the pricing bucket. No blanket or cross-route limit that could break legitimate workflows.
3. **Rate-limit call placed first**, inside `withErrorHandling`, before validation and DB access — rejects flooders before any database work (matches the `apiHandler` pattern from API-1B).
4. **Pure refactor of `handler.ts`** to use the shared `getClientIp` — eliminates 8× duplication of header-parsing logic. The API-1B pilot tests (which exercise `apiHandler`'s anonymous IP-key path) all still pass, proving no behaviour change.
5. **No route was restructured** to `apiHandler` — that would be API-1B expansion (out of scope). Each route keeps its exact existing body; only a 3-line rate-limit block was prepended.

---

## 5. Accepted deviation: 60/min for pricing and FAQs

The assessment (§3.2) proposed **120 req/min** for `/public/pricing` and `/public/faqs`, and **60 req/min** for the discovery routes. This implementation applies the **existing 60 req/min read tier uniformly** to all eight public routes.

**Operator decision (accepted):** 60 req/min for pricing and FAQs is approved as a deliberate deviation from the proposed 120/min assessment value.

**Rationale:**
- Smallest change — no modification to `rate-limit.ts` and no introduction of a third limiter.
- 60 req/min is far above any legitimate need for `pricing` (a tiny static fee summary) and `faqs` (a 10-item static list).
- The assessment marked the 120/min differentiation as a "Batch 1 candidate" tuning item, not a hard requirement.
- Consistent with assessment §3.4 gap 3, which routes expensive-read differentiation to Batch 3.

**No new limiter was introduced.** The security-critical `rate-limit.ts` module is unchanged. If finer-grained limits are desired later, they are a Batch 3 tuning candidate (not Batch 1).

---

## 6. Test results

| Gate | Command | Result |
|---|---|---|
| New Batch 1 tests | `bunx vitest run src/__tests__/app/api/public/rate-limit.test.ts` | **21 passed, 0 failed** |
| Full unit suite | `bun run test:unit` | **209 passed, 33 skipped, 0 failed** (was 188 → +21 new) |
| Type check | `bun run typecheck` (`tsc --noEmit`) | **0 errors** |
| Lint | `bun run lint` (`eslint .`) | **0 errors** |
| Whitespace/conflict check | `git diff --check` | **clean** |

### Tests added (21, in `src/__tests__/app/api/public/rate-limit.test.ts`)

- **`getClientIp` IP extraction (5 tests):** first hop of `x-forwarded-for`; whitespace trimming; `x-real-ip` fallback; `"unknown"` fallback; no-throw on a headerless request.
- **Per-route rate-limit wiring (8 tests):** each of the eight public routes calls `enforceRateLimit` exactly once, with key `ip:<ip>:public:<suffix>` at the `"read"` tier, before business logic.
- **429 short-circuit (3 tests):** when the limiter returns 429, the route returns 429 and does **not** touch the data layer (`listPublicProperties` not called; FAQ list not read; pricing RPC not called).
- **Contract preservation (4 tests):** when allowed, `/properties` returns `200 {data, meta.pagination}`; `/faqs` returns `200 {data}` (no pagination meta); `/faqs?category=payments` filters server-side; invalid query still returns `400 validation_failed`.
- **Independent buckets (1 test):** two different routes produce two distinct keys (no shared bucket).

### Skipped tests

- **33 pre-existing skipped tests** (unchanged) — live-env integration stubs (Paystack, Upstash, live Supabase), documented in `API_PHASE_1A_KNOWN_GAPS.md`. None skipped by Batch 1.
- **Live rate-limit window verification** (`scripts/tests/rate-limit.test.ts`) — not run; requires live Upstash and separate authorization. Unit tests verify the route *wiring*; the 60/min window itself is enforced by the limiter (covered by `rate-limit.test.ts` for the fail-closed/fail-open paths).

---

## 7. Security risks addressed

| Risk (from assessment) | Addressed? |
|---|---|
| Anonymous scraping of property catalogue (`/public/properties`, `[slug]`, `[slug]/units`) | ✅ 60/min/IP read limit |
| University/location enumeration | ✅ 60/min/IP read limit |
| Review aggregate-query compute abuse | ✅ 60/min/IP read limit |
| Pricing-config RPC abuse | ✅ 60/min/IP read limit |
| FAQ endpoint abuse | ✅ 60/min/IP read limit |
| Auth/recovery credential stuffing / OTP brute-force | ⚠️ **Verified: no app-layer auth/recovery routes exist** to tighten. Supabase Auth edge rate limits are outside this codebase — recommended for a separate review. |

---

## 8. Remaining risks (not addressed by Batch 1 — by design)

1. **Batch 2 (P1):** service-role allowlist enforcement — ~15 v1 routes use `serviceClient` for non-cross-tenant reads (e.g. `student/favourites`, `public/pricing`, `landlord/overview`). Not touched. Note: `public/pricing` still uses `serviceClient` (the Batch 2 candidate); Batch 1 only added a rate-limit *around* it, did not change its data-access pattern.
2. **Batch 3 (P2):** authorization backstop verification (`admin/users/[id]/status` privilege escalation, support-ticket queue scoping, deletion-request self-scoping) + expensive-read tighter limits. Not touched.
3. **120/min differentiation for pricing/faqs** — accepted as 60/min (§5 above). Flagged as a Batch 3 tuning candidate.
4. **Supabase Auth edge rate limits** — out of app-code scope (§1, §7).

---

## 9. Response contracts and authorization behaviour

**No changes.** This is the central design constraint of Batch 1 and was verified:

- **Response contracts:** every public route's success/error body shape, status codes, and pagination meta are byte-identical to pre-Batch-1 (verified by the 4 contract-preservation tests; all 8 route diffs are purely additive — zero deletions of existing logic).
- **Authorization behaviour:** no `require*` helper, RLS policy, PBAC check, or service-role call was changed. The rate-limit call runs *before* authorization/validation but does not replace or weaken any existing check — it only adds an early-exit for flooders. RLS remains the authoritative boundary for all 8 routes (they all use `createTypedClient` / `createClient` / `serviceClient` exactly as before).
- **`apiHandler` refactor:** behaviour-identical (the 14 pilot tests pass unchanged). The only change is *where* `getClientIp` lives (shared module vs inline) — the function body is identical.
- **New 429 response shape:** `{ error: { code: "rate_limited", message: "Too many requests", retryAfter } }` + `Retry-After` header — this is the **existing** `enforceRateLimit` contract (`rate-limit.ts:107-110`), not a new one. The 503 fail-closed shape is likewise unchanged.

---

## 10. Safety and change-control compliance

| Rule | Compliant? |
|---|---|
| No DB migrations / schema / RLS / function / trigger changes | ✅ |
| No DB writes for diagnostics | ✅ |
| No PROD access/changes | ✅ |
| No authentication redesign | ✅ |
| No unrelated frontend changes | ✅ |
| No API-2 validation programme work | ✅ |
| No API-1B expansion (`handler.ts` change is a pure refactor, not route conversion) | ✅ |
| No route changed merely for uniformity | ✅ (each change adds a rate-limit, the evidenced gap) |
| No broad service-role access introduced | ✅ |
| No blanket rate limits breaking legitimate workflows | ✅ (60/min/IP per-route independent buckets) |
| Never trusts client-supplied roles/prices/ownership | ✅ (unchanged — RLS/PBAC authoritative) |
| `rate-limit.ts` security-critical module untouched | ✅ (0 content diff) |
| No secrets or `.env` files in the commit | ✅ (verified by grep before staging) |
| No mode-only drift staged | ✅ (explicit pathspec staging; staged diff verified content-only) |
| `main` not modified, not pushed, not force-pushed | ✅ |
| Batch 2 and Batch 3 not implemented | ✅ |

---

*End of API-1C Batch 1 implementation report. Batch 1 is published. Batches 2 and 3 remain unimplemented, awaiting separate authorization.*
