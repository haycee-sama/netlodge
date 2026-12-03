# API-4 Implementation Report — First Gate

**Phase:** API-4 — Documentation + OpenAPI
**Date:** 2026-12-03
**Authority:** Chief Engineer (API-4 programme directive, 2026-12-03)
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting HEAD:** `437d92eb823947c5ee1d3c5f34b8826fed19d2a9` (API-3 final)
**Status:** **FIRST GATE — proposed scope + first batch. Implementation NOT started. Awaiting Chief Engineer approval.**

> API-4 is NOT self-certified. This report presents the formal definition, the
> entry-gate/dependency assessment against API-3, and the proposed first
> implementation batch. Per the directive §7, implementation does not begin
> until the first gate is approved.

---

## 1. Preflight result

| Check | Value |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` |
| Local HEAD (after fast-forward) | `437d92eb823947c5ee1d3c5f34b8826fed19d2a9` |
| Remote tip (`origin/feature/api-programme-1a-1b-1c`) | `437d92eb823947c5ee1d3c5f34b8826fed19d2a9` → **PARITY** |
| `main` / `origin/main` | `4f0b87e46e3160cf091522e765dc5d666b6add00` (unchanged) |
| Working tree (content) | 0 staged, 0 unstaged content changes |
| Local-only scripts preserved | `scripts/gap_f3_probe_verification_state.py`, `scripts/gap_f3_verify_test_env.py` (untracked, preserved) |
| `.env*` ignore | `.gitignore` line 34; `.env.local` perms `755` (no values printed) |
| Deps | pino 9.14.0, next 16.4.6 (reinstalled after sandbox reset) |
| Baseline tests | **882 pass / 33 skip / 0 fail** (50 files) — matches API-3 published state |

**Note on a recovered anomaly:** the sandbox had been recycled to an older commit
(`82044bc`, an API-1C/GAP-F3 commit) with `node_modules` reset to next 16.4.3.
The working tree showed 881 "modified" files, verified to be **pure file-mode
changes** (644→755, zero content diff). With `core.fileMode=false` the tree was
content-clean, so I fast-forwarded local to `437d92e` (no commits lost, no
content discarded, untracked scripts preserved). No reset/checkout/clean was
used. `main` was never touched.

---

## 2. Formal API-4 definition (from the authoritative roadmap)

Source: `docs/api/API_IMPLEMENTATION_ROADMAP.md` §"Phase API-4" (lines 134–159)
and `docs/api/API_ARCHITECTURE_PROPOSAL.md` §15 item 4 (line 264).

### 2.1 Title and objective

**Phase API-4: Documentation + OpenAPI (1–2 weeks).**
Objective (roadmap line 137): *"Make the API self-documenting and consumable."*

### 2.2 Explicitly defined deliverables

| # | Deliverable | Source |
|---|---|---|
| D1 | OpenAPI 3.1 spec generated from Zod schemas (`zod-to-openapi` or similar), documenting all 191 routes with request/response examples | Roadmap task 1 |
| D2 | Static API documentation site deployed from the spec (e.g. Scalar, Stoplight), including authorization model, error codes, pagination, idempotency, rate-limiting docs | Roadmap task 2 |
| D3 | Frontend/backend permission mapping (frontend `Action` type ↔ backend permission codes), per Database Dependency Map §4 | Roadmap task 3 |
| D4 | Runbook updates: `CRON_SECRET`, worker secret, `PAYOUTS_ENABLED`; admin client allowlist; webhook verification standard | Roadmap task 4 |

### 2.3 Entry requirements and dependencies

- **Gate 3 approval (end of API-3) — REQUIRED** (roadmap line 216/219: *"No
  phase proceeds without Chief Engineer approval at the preceding gate."*).
  API-3 is **conditionally accepted, not finally closed** (see §3). The Chief
  Engineer's 2026-12-03 directive authorizes beginning API-4, which I read as
  Gate 3 approval. **This should be confirmed.**
- Dependency graph (roadmap §180): API-4 depends on API-1 (`apiHandler`),
  API-2 (Zod validation on all routes + standardized pagination/idempotency),
  API-3 (logging/middleware). API-4 is purely additive documentation — no
  change to runtime behavior, RLS, RPCs, or business rules.

### 2.4 Exit / acceptance criteria (roadmap lines 156–159)

- OpenAPI spec published.
- API documentation site live.
- **90% route test coverage** (191 × 0.9 ≈ 172 routes).

### 2.5 Architecture decisions still proposed / awaiting approval

| Decision | Status | Action needed |
|---|---|---|
| Choice of OpenAPI generator (`zod-to-openapi` vs `@asteasolutions/zod-to-openapi` vs hand-rolled registry) | **Proposed** — not in repo, not installed | Chief Engineer approval of the library (free OSS dev-dep) |
| Choice of docs-site renderer (Scalar vs Stoplight vs Redocly) | **Proposed** | Chief Engineer approval of renderer + hosting (static, no credentials) |
| Spec authoring model: introspect route-local Zod consts vs extract schemas to a `registry/` | **Proposed** — affects 134 routes with inline Zod | Chief Engineer approval of the authoring model (largest scope/risk lever) |
| 90% route coverage as an API-4 exit criterion | Defined in roadmap, but overlaps with API-1/2/3 coverage work | Confirm whether the coverage gap (~37 routes from 70.68%→90%) is in API-4 scope or a separate track |

### 2.6 Overlap with API-1 / API-2 / API-3

- **Coverage (90% exit criterion):** current 135/191 = 70.68%. Reaching 90%
  (~172) needs ~37 more routes — this is test-writing work that overlaps with
  the API-1/2/3 coverage programme, not documentation. Recommend treating it
  as a separate track or confirming it is deferred.
- **Validation gaps:** API-2 exit criterion was "0 partial routes (all 191
  have validation)". 134/191 routes have inline Zod today; ~57 do not (cron,
  webhooks, internal, some admin). The OpenAPI spec can only be auto-generated
  for routes that have Zod schemas — the ~57 without are a prerequisite gap
  (carry-over from API-2), not an API-4 invention.
- **Idempotency / pagination standardization** (API-2) feed the docs-site
  content (D2) but are not re-implemented in API-4.

### 2.7 Implementation work vs operational / infrastructure prerequisites

| Item | Type |
|---|---|
| D1 OpenAPI spec generation (code) | Implementation |
| D1 schema extraction/registry (if chosen) | Implementation (touches 134 route files — large) |
| D2 docs-site build + deploy | Implementation (static) + **infra** (hosting decision) |
| D3 permission-mapping doc | Implementation (documentation only) |
| D4 runbook updates | Implementation (documentation only) |
| Adding `zod-to-openapi` / Scalar deps | **Decision required** (dev-dep approval) |
| 90% route coverage | Implementation (test-writing) — confirm in-scope |

---

## 3. API-3 carry-forward (limitations preserved — NOT resolved by API-4)

API-3 remains **conditionally accepted, not finally closed**. The following are
outstanding and must NOT be claimed resolved by virtue of API-4 beginning:

1. **GAP-7 TEST-only read-only DB privilege — BLOCKED.** No TEST database
   exists; the only `DATABASE_URL` targets a production Supabase pooler.
   `scripts/gap7_privilege_inspection.py` is delivered (safe, read-only,
   credential-masking) for use once a TEST DB + read-only role are approved.
   API-4 does not touch this.
2. **Monitoring & alert delivery — NOT CONFIGURED.** A Tier-1 proposal exists
   (`API_3_CONDITION2_ALERT_DELIVERY_PROPOSAL.md`); requires one free-tier
   aggregator + one webhook secret. API-4 documentation may *describe* the
   intended alert model but does not configure delivery.
3. **16 webhook/worker reliability tests are mock-based evidence**, not proof
   of live payment-provider or production reliability. API-4 does not add live
   evidence.
4. **Route coverage 135/191 (70.68%)**, ~6 routes only partially covered
   (auth+UUID only). The API-4 90% exit criterion is open unless the coverage
   track is confirmed in-scope.
5. **33 live-integration tests remain skipped** (require live Next.js dev
   server + TEST Supabase + Paystack TEST mode + Upstash Redis).
6. **Operational reliability + reconciliation concerns remain open** until
   independently resolved.

No infrastructure, production, credential, or external-service changes are
made in API-4 without separate approval.

---

## 4. Architecture and safety constraints (confirmed)

API-4 preserves the established architecture (directive §4 + arch proposal §14):
- One API by business domain; Next.js App Router route structure + `{data}`/`{error}` response envelope unchanged.
- Server-side authn/authz; DB RLS + authoritative DB permissions; existing RBAC/PBAC/ABAC/ReBAC boundaries.
- Server-calculated financial values in kobo; immutable ledger + reversal-based corrections.
- Paystack verification + idempotency safeguards; Pino logging + correlation-ID conventions; proxy defense-in-depth.

**API-4 will NOT:** rebuild app/DB; create duplicate endpoints or parallel authz;
weaken RLS / bypass authz with service-role; add migrations/RPCs/grants/role/schema
changes (API-4 is documentation-only — none of its deliverables require DB
changes); introduce paid services/external accounts/credentials without approval;
modify PROD or run live payment/booking/payout/transfer tests; merge into `main`.

---

## 5. Proposed first implementation batch (awaiting approval)

### 5.1 Selection rationale

The smallest independently-testable first batch is the **OpenAPI spec
foundation** — without it, D2 (docs site), D3 (permission mapping, which feeds
spec security schemes), and D4 (runbooks, which reference the spec) cannot
land cleanly. But the spec's authoring model is the largest scope/risk lever,
so the first batch establishes the foundation + proves the model on a small,
representative slice rather than touching all 191 routes at once.

### 5.2 Proposed Batch API-4-1: OpenAPI spec scaffold + representative slice

**Scope (smallest safe increment):**
1. Add a **spec generator** under `src/lib/api/openapi/` that produces an
   OpenAPI 3.1 document. **Library choice pending approval** (§2.5).
2. Establish a **schema registry pattern** (`src/lib/api/openapi/registry.ts`)
   so route-local Zod schemas can be registered for spec generation WITHOUT
   rewriting all 134 routes in batch 1.
3. Wire a **representative slice** — 6–8 routes spanning the categories the
   directive cares about (financial, booking, admin verification, landlord/
   agent ownership, webhook, cron/worker) — into the registry as the proof of
   the model.
4. Add a **build script** (`scripts/generate_openapi_spec.ts`) that emits
   `docs/api/openapi.json` + a Vitest test asserting the spec is valid
   OpenAPI 3.1 and covers the wired slice.
5. Add an **API-4 test** asserting the spec does not leak secrets (no
   `Authorization`/`x-api-key` examples with real values; SYNTHETIC examples
   only) and that security schemes match the existing auth model.

**Files proposed (mapped to deliverables):**

| File | Deliverable | New/Modified |
|---|---|---|
| `src/lib/api/openapi/registry.ts` | D1 | New |
| `src/lib/api/openapi/generator.ts` | D1 | New |
| `src/lib/api/openapi/security.ts` (auth schemes) | D1/D3 | New |
| `scripts/generate_openapi_spec.ts` | D1 | New |
| `docs/api/openapi.json` (generated, committed) | D1 | New |
| `src/__tests__/lib/api/openapi/generator.test.ts` | D1 | New |
| `package.json` (dev-dep: chosen generator lib) | D1 | Modified — **approval gate** |
| `docs/api/API_4_IMPLEMENTATION_REPORT.md` (this file, updated) | §7 | Modified |

**Risks recorded (directive §5):**
| Risk | Severity | Mitigation |
|---|---|---|
| New dev-dependency supply-chain risk | MEDIUM | Choose a well-maintained, widely-used OSS lib; pin version; audit `npm audit` |
| Spec drift from actual route behavior | MEDIUM | Generator reads registered Zod schemas (the same schemas routes validate with); test asserts slice coverage |
| Secret leakage in examples | HIGH | SYNTHETIC examples only; automated secret-scan on the generated spec; review staged diff |
| Scope creep into 134-route rewrite | MEDIUM | Batch 1 wires only 6–8 routes; registry pattern lets later batches increment |
| Accidental runtime behavior change | LOW | API-4 is documentation-only; no route handler changes in batch 1 |
| Touching RLS/authz | NONE | No DB/authz changes; spec only describes existing model |

**Baseline tests before modifying existing behavior:** the full suite (882 pass
/ 33 skip) is the baseline; batch 1 adds tests, changes no runtime code, so the
baseline must remain green after the batch.

### 5.3 What Batch API-4-1 does NOT do (deferred to later batches / approval)

- Does NOT wire all 191 routes (later batches, incrementally).
- Does NOT deploy the docs site (D2 — Batch API-4-2, needs renderer + hosting approval).
- Does NOT write the permission-mapping doc (D3 — Batch API-4-3).
- Does NOT update runbooks (D4 — Batch API-4-4).
- Does NOT raise coverage to 90% (separate track — confirm scope).
- Does NOT add migrations, RPCs, grants, role changes, or any DB change.

---

## 6. Authorization boundary — what I am authorized to implement vs what needs approval

### Authorized to implement (once first gate approved)
- The OpenAPI spec scaffold + registry pattern + 6–8 route slice + generator
  script + tests (Batch API-4-1), **conditional on the library choice being
  approved**.

### Requires Chief Engineer approval BEFORE implementation
1. **OpenAPI generator library** (e.g. `@asteasolutions/zod-to-openapi`).
   Rationale: new dev-dependency. Recommendation: `@asteasolutions/zod-to-openapi`
   (most widely used, Zod 4-compatible, MIT). Awaiting approval.
2. **Spec authoring model** — registry extraction vs full route rewrite.
   Recommendation: registry pattern (incremental, lowest risk). Awaiting approval.
3. **Confirmation that Gate 3 (API-3) is approved** given API-3 is only
   conditionally accepted. The directive authorizes beginning API-4; I read
   this as Gate 3 approval but want it explicit.
4. **Scope of the 90% coverage exit criterion** — is the ~37-route coverage
   gap part of API-4, or a separate track? Awaiting confirmation.
5. (Later batches) **Docs-site renderer + hosting** for D2.

---

## 7. Validation plan (per batch, before publication)

Each batch will run and report: focused tests → full Vitest → `tsc --noEmit` →
ESLint → production build (where feasible) → `git diff --check` → secret/sensitive
scan → full staged-diff review → confirmation no unauthorized migrations/env/
credentials/local-only scripts included. Only fully-validated batches are
committed + pushed; local HEAD must equal remote feature-branch HEAD; `main`/
`origin/main` must remain `4f0b87e`; working tree clean apart from preserved
local-only scripts.

**Current baseline (this gate, no implementation yet):**
- Vitest: 882 pass / 33 skip / 0 fail.
- tsc: clean. ESLint: clean. Build: exit 0 (API-3 BUILD_ID `pZ0QRzhesh6TI2pt6XSZe`).

---

## 8. Next proposed batch (preview, not started)

- **Batch API-4-2:** docs-site renderer (Scalar) wired to `openapi.json`,
  served as a static route under `/api-docs`, + D2 documentation content
  (auth model, error codes, pagination, idempotency, rate-limiting). Needs
  renderer + hosting approval.

---

## 9. Status

**FIRST GATE.** Formal API-4 definition established; entry-gate/dependency
assessment against API-3 complete; API-3 limitations carried forward;
Batch API-4-1 proposed with file map, risks, and validation plan.
**Implementation has NOT started.** Awaiting Chief Engineer approval of:
(1) generator library, (2) authoring model, (3) Gate 3 confirmation,
(4) 90%-coverage scope.

API-4 is NOT self-certified. No merge to `main`. No API-5 begun.

*End of API-4 first-gate report.*
