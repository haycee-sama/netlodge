# API-3 Batch 3 — Authorization Inventory and Remediation Plan

**Programme:** API-3 (Observability + middleware), Batch 3 of 5
**Scope:** Inventory and planning only — re-verify the roadmap's GAP-1 (38 RLS-only) and GAP-2 (6 `requireAuth`-only) route inventories against current source. **No implementation.**
**Author:** Engineering (automated)
**Date:** 2026-12-01
**Branch:** `feature/api-programme-1a-1b-1c`
**Starting commit:** `258b3c365b2f9953848b3b858f2ca1f87ea0f854` (Batch 2)
**Status:** INVENTORY COMPLETE. **No authorization remediation required.** Stopping for Chief Engineer review.

---

## Executive summary

The API-3 roadmap's GAP-1 ("38 RLS-only routes") and GAP-2 ("6 `requireAuth`-only routes") were re-inventoried against the **current** source tree (192 route files), not the historical API-0 audit. The directive's caution was warranted: the counts and the security framing have both drifted.

**Headline findings:**

1. **GAP-1 count is unchanged at 38**, but the security characterization is wrong. Every one of the 38 routes has a **legitimate** authorization story — either RLS self-scope (`user_id = auth.uid()`), a SECURITY DEFINER RPC that raises `'Not authorized'`/`'Not your case'`, or an explicit in-app ownership check. **There are 0 genuine authorization gaps.** The roadmap's recommendation to "add `requirePermission`/`requireAccountActive` to the 38 RLS-only routes" would be **misapplied**: most of these routes serve a requester reading their *own* data, where no permission code applies, and they already call `requireAccountActive()`.

2. **GAP-2 count dropped from 6 to 2** (API-1C/API-2 remediated 4). The 2 remaining `requireAuth`-only routes are both **intentional**:
   - `/api/v1/me/permissions` — deliberately relaxed from `requireAccountActive` to `requireAuth` in a Phase 1 fix so pending-verification users can load the dashboard shell (returns only the caller's own roles + permission codes; no sensitive data).
   - `/api/v1/student/overview` — `requireAuth` + own-row RLS reads (own bookings, payments, conversations, notifications). No cross-tenant risk.
   - The 6th historical member, `/api/v1/student/account/deletion-request`, is `requireAuth`-only AND uses `serviceClient()` (bypasses RLS) — but it is a **non-functional route**: the `account_deletion_requests` table and the `request_account_deletion`/`cancel_account_deletion` RPCs are **absent from all migrations and `database.types.ts`**. This is a **known, tracked, confirmed schema gap** (`API_FINAL_ACCEPTANCE_REPORT.md` §9.1; scope plan §64), awaiting separate migration authorization. It is not a new urgent defect.

3. **The roadmap's Batch 3 premise ("add explicit app-layer checks to ~44 routes") is not supported by the current source.** No route was found that operates on a non-owned resource without an app-layer ownership check, a SECURITY DEFINER RPC authorization, or RLS row-visibility. The defense-in-depth architecture is already correct.

**Recommendation:** API-3 Batch 3 as originally scoped (route-authorization remediation) requires **no implementation**. The Chief Engineer may close GAP-1/GAP-2 as "verified adequate" and redirect Batch 3 effort, or authorize the optional hardening / non-authorization findings documented in §7–§8 (none of which are security gaps).

---

## 1. Objective and authorization

Chief Engineer accepted Batch 2 with conditions and authorized **Batch 3 inventory and planning only**. The directive mandated: re-inventory the 38 GAP-1 and 6 GAP-2 routes from current source (do not assume historical counts); record 9 attributes per route; distinguish authentication from authorization; do not add redundant checks where a route has a justified explicit policy; do not implement remediation; document ambiguous routes; stop for review if an urgent defect appears; stage only documentation files.

This batch grants, for Batch 3 only: the inventory and planning work. GAP-1/GAP-2 remediation (if any) requires a separate authorization. No schema/RLS/migration/credential changes. No live side-effecting operations.

---

## 2. Preflight

| Check | Result |
|---|---|
| Branch | `feature/api-programme-1a-1b-1c` ✓ |
| HEAD local | `258b3c365b2f9953848b3b858f2ca1f87ea0f854` (== Batch 2 commit) ✓ |
| Remote feature tip | `258b3c3...` (local == remote) ✓ |
| Working tree | clean (0 staged, 0 unstaged, 0 untracked non-gap) ✓ |
| `.env.local` | mode `0600`, gitignored ✓ |
| `core.fileMode` | `false` local-only, global unset ✓ |
| `gap_f3_*` scripts | 6 present, unchanged ✓ |
| `main` / `origin/main` | both `4f0b87e46e3160cf091522e765dc5d666b6add00` — unchanged ✓ |

Preflight passed. No recovery needed.

---

## 3. Method

A read-only inventory script (`scripts/batch3_authz_inventory.py`, local-only, not staged) walks every `src/app/api/**/route.ts` (192 files), extracts exported HTTP methods, and classifies each handler's authz pattern by scanning for the `require*` helper calls and special-auth markers (CRON_SECRET, Paystack signature verification, WORKER_SECRET). The classifier was iterated twice: the first pass had two bugs (missed non-async `export function GET()` handlers; false-positive webhook flagging from the word "paystack" appearing in comments). Both were fixed and the final counts confirmed by an independent `grep` cross-check.

Two parallel read-only subagents then read every GAP-1 and GAP-2 route file in full and reported the 9 required attributes per route, consulting the migrations to confirm which RPCs are `SECURITY DEFINER` and what they check internally. The deletion-request RPC absence was confirmed directly against the migrations and `database.types.ts`.

**No source files were modified. No tests were run that touch the database.** tsc (0 errors) and eslint (0 errors) were re-run only to confirm the working tree is unchanged.

---

## 4. Re-inventory results (current source, 192 routes)

### 4.1 Tier distribution

| Tier | Count | Description |
|---|---:|---|
| privileged | 131 | Calls `requirePermission`/`requirePermissionAnyOf`/`requirePropertyOwnership`/`requirePropertyManagement`/`requireActiveAssignment`/`requireRole`/`requireMfa` (all internally call `requireAccountActive`) |
| session-active | 38 | Calls `requireAccountActive()` only — **GAP-1 candidates** |
| session | 2 | Calls `requireAuth()` only — **GAP-2 candidates** |
| optional-auth | 1 | Calls `getCurrentUser()` (returns null if unauthenticated) |
| public | 9 | No auth (marketplace, pricing, FAQs, locations) |
| cron | 9 | CRON_SECRET bearer |
| webhook | 1 | Paystack HMAC-SHA512 signature verification |
| internal | 1 | WORKER_SECRET |
| **Total** | **192** | |

**Count drift vs. the historical API-0 audit** (`API_EXISTING_ENDPOINT_INVENTORY.md`):

| Pattern | Historical (API-0) | Current (Batch 3) | Delta |
|---|---:|---:|---|
| permission / ownership / role / mfa | 109 + 17 = 126 | 131 | +5 (API-1C/API-2 added privileged routes; ownership helpers reclassified into privileged) |
| session-active (GAP-1) | 38 | 38 | 0 |
| session (GAP-2) | 6 | 2 | **−4** (API-1C/API-2 remediated 4 routes to `requireAccountActive`) |
| optional-auth | 0 | 1 | +1 (`student/bookings/pricing` uses `getCurrentUser` — pricing is public, personalization optional) |
| public | 9 | 9 | 0 |
| cron / webhook / internal | 12 | 11 | −1 (one webhook route consolidated) |
| **Total** | **191** | **192** | +1 |

The directive's caution ("Do not assume the historical counts remain accurate") was specifically vindicated for GAP-2: **6 → 2**.

### 4.2 GAP-1 — 38 `requireAccountActive`-only routes (full list)

| # | Methods | Route | File |
|---|---|---|---|
| 1 | GET | /api/v1/agent/account | api/v1/agent/account/route.ts |
| 2 | POST | /api/v1/agent/assignments/{id}/accept | api/v1/agent/assignments/[id]/accept/route.ts |
| 3 | POST | /api/v1/agent/assignments/{id}/reject | api/v1/agent/assignments/[id]/reject/route.ts |
| 4 | GET | /api/v1/agent/assignments/{id} | api/v1/agent/assignments/[id]/route.ts |
| 5 | GET,PATCH | /api/v1/agent/profile | api/v1/agent/profile/route.ts |
| 6 | GET | /api/v1/agent/referrals | api/v1/agent/referrals/route.ts |
| 7 | POST | /api/v1/agent/support/tickets/{id}/messages | api/v1/agent/support/tickets/[id]/messages/route.ts |
| 8 | POST | /api/v1/agent/support/tickets/{id}/reopen | api/v1/agent/support/tickets/[id]/reopen/route.ts |
| 9 | GET | /api/v1/agent/support/tickets/{id} | api/v1/agent/support/tickets/[id]/route.ts |
| 10 | POST | /api/v1/landlord/documents | api/v1/landlord/documents/route.ts |
| 11 | GET,PATCH | /api/v1/landlord/notification-preferences | api/v1/landlord/notification-preferences/route.ts |
| 12 | GET,PATCH | /api/v1/landlord/profile | api/v1/landlord/profile/route.ts |
| 13 | GET | /api/v1/landlord/referrals | api/v1/landlord/referrals/route.ts |
| 14 | POST | /api/v1/landlord/support/tickets/{id}/messages | api/v1/landlord/support/tickets/[id]/messages/route.ts |
| 15 | POST | /api/v1/landlord/support/tickets/{id}/reopen | api/v1/landlord/support/tickets/[id]/reopen/route.ts |
| 16 | GET | /api/v1/landlord/support/tickets/{id} | api/v1/landlord/support/tickets/[id]/route.ts |
| 17 | GET,POST | /api/v1/landlord/verification-cases | api/v1/landlord/verification-cases/route.ts |
| 18 | GET | /api/v1/landlord/verification-status | api/v1/landlord/verification-status/route.ts |
| 19 | GET | /api/v1/me/permissions | api/v1/me/permissions/route.ts |
| 20 | GET | /api/v1/referrer/profile | api/v1/referrer/profile/route.ts |
| 21 | GET | /api/v1/student/account | api/v1/student/account/route.ts |
| 22 | POST | /api/v1/student/avatar | api/v1/student/avatar/route.ts |
| 23 | POST | /api/v1/student/conversations/{id}/messages/{messageId}/report | api/v1/student/conversations/[id]/messages/[messageId]/report/route.ts |
| 24 | GET | /api/v1/student/discover | api/v1/student/discover/route.ts |
| 25 | POST | /api/v1/student/documents | api/v1/student/documents/route.ts |
| 26 | DELETE | /api/v1/student/favourites/{id} | api/v1/student/favourites/[id]/route.ts |
| 27 | GET,POST | /api/v1/student/favourites | api/v1/student/favourites/route.ts |
| 28 | GET,PATCH | /api/v1/student/profile | api/v1/student/profile/route.ts |
| 29 | GET | /api/v1/student/refunds | api/v1/student/refunds/route.ts |
| 30 | POST | /api/v1/student/support/tickets/{id}/messages | api/v1/student/support/tickets/[id]/messages/route.ts |
| 31 | POST | /api/v1/student/support/tickets/{id}/reopen | api/v1/student/support/tickets/[id]/reopen/route.ts |
| 32 | GET | /api/v1/student/support/tickets/{id} | api/v1/student/support/tickets/[id]/route.ts |
| 33 | DELETE,GET | /api/v1/verification/cases/{id}/documents/{documentId} | api/v1/verification/cases/[id]/documents/[documentId]/route.ts |
| 34 | GET,POST | /api/v1/verification/cases/{id}/documents | api/v1/verification/cases/[id]/documents/route.ts |
| 35 | GET,PATCH | /api/v1/verification/cases/{id} | api/v1/verification/cases/[id]/route.ts |
| 36 | GET,POST | /api/v1/verification/cases | api/v1/verification/cases/route.ts |
| 37 | GET | /api/v1/verification/requirements | api/v1/verification/requirements/route.ts |
| 38 | GET | /api/v1/verification | api/v1/verification/route.ts |

### 4.3 GAP-2 — 2 `requireAuth`-only routes

| # | Methods | Route | File |
|---|---|---|---|
| 1 | DELETE,GET,POST | /api/v1/student/account/deletion-request | api/v1/student/account/deletion-request/route.ts |
| 2 | GET | /api/v1/student/overview | api/v1/student/overview/route.ts |

### 4.4 Optional-auth route (cross-reference, not GAP-1/GAP-2)

| Methods | Route | File | Note |
|---|---|---|---|
| GET | /api/v1/student/bookings/pricing | api/v1/student/bookings/pricing/route.ts | `getCurrentUser()` — pricing is public; personalization optional. Not a gap. |

---

## 5. Per-route 9-attribute inventory

The 9 attributes per route (method/path; public/authenticated/privileged; existing auth helpers; existing app-layer authz checks; ownership/assignment/role/verification/account-status constraints; RLS authoritative boundary; legitimate-RLS-reliance rationale; precise missing control; proposed remediation + test) were recorded for all 38 GAP-1 + 2 GAP-2 routes. The full per-route detail is extensive; below is the **classification by pattern** with representative evidence. The complete machine-readable inventory is in `scripts/batch3_authz_inventory.json` (local-only).

### 5.1 Pattern A — Own-row read/write via RLS self-scope (LEGITIMATE; no change)

**Routes (20):** agent/account, agent/profile (GET/PATCH), agent/referrals, agent/assignments/{id} (GET), landlord/notification-preferences (GET/PATCH), landlord/profile (GET/PATCH), landlord/referrals, landlord/verification-status, landlord/verification-cases (GET/POST), referrer/profile, student/account, student/favourites (GET/POST), student/favourites/{id} (DELETE), student/profile (GET/PATCH), student/refunds, verification, verification/requirements, verification/cases (GET/POST).

**Why legitimate:** Each route reads or writes rows where `user_id`/`entity_user_id`/`requester_id`/`id` equals the caller's `profileId` (derived from `getUser()`, never the client). RLS policies enforce `user_id = self_profile_id()` (e.g. `favourites_self FOR ALL`, `verification_cases_select_self_or_officer`, `support_tickets_select`). The routes add `.eq("user_id", profileId)` as redundant defense-in-depth. No cross-tenant risk: a foreign user's rows are invisible (RLS) or returned as 404 (concealment). No permission code applies — these are "manage my own data" operations, not business privileges.

**Evidence example** — `student/favourites/[id]/route.ts:21`: `await supabase.from("favourites").delete().eq("id", parsed.data).eq("user_id", profileId)` with `count: "exact"`; 0 rows → `not_found`. RLS `favourites_self` is the authoritative boundary; the `.eq("user_id", profileId)` is belt-and-braces. The 404-on-not-yours avoids existence leak.

**Missing control: none.** Proposed remediation: **no change**.

### 5.2 Pattern B — SECURITY DEFINER RPC authorizes internally (LEGITIMATE; no change)

**Routes (10):** agent/support/tickets/{id}/messages, agent/support/tickets/{id}/reopen, landlord/support/tickets/{id}/messages, landlord/support/tickets/{id}/reopen, student/support/tickets/{id}/messages, student/support/tickets/{id}/reopen, verification/cases/{id} (PATCH — submit/resubmit), plus the support-ticket detail GETs that rely on RLS.

**Why legitimate:** The route delegates the operation to a SECURITY DEFINER RPC that itself calls `self_profile_id()` + `is_account_active()` and raises `'Not authorized'`/`'Not your case'` if the caller is not the requester/assignee/staff/case-owner. The route maps the RPC's error to the stable 401/403/404 envelope. This is the correct "thin wrapper" architecture — the DB is the authoritative boundary.

**Evidence example** — `add_ticket_message` (migration 0054, SECURITY DEFINER): fetches the ticket `FOR UPDATE`, raises `'Not authorized to message this ticket'` unless `requester_id = actor OR assigned_to = actor OR has_permission('support.tickets.read')`; enforces closed-ticket + visibility rules. `student/support/tickets/[id]/messages/route.ts` calls it and maps `'not authorized'` → `fail("unauthorized", ...)`.

**Evidence example** — `submit_verification_case` / `resubmit_verification_case` (migrations 0079 / 0028, SECURITY DEFINER): raise `'Not your case'` if `entity_user_id <> actor`. `verification/cases/[id]/route.ts` PATCH delegates to these RPCs.

**Missing control: none.** Proposed remediation: **no change**. (Optional: remove the dead `requirePermission` import in 6 support-ticket files — see §8.1.)

### 5.3 Pattern C — Explicit in-app ownership check + RLS backstop (LEGITIMATE; exemplary defense-in-depth)

**Routes (6):** landlord/documents (POST), student/documents (POST), student/conversations/{id}/messages/{messageId}/report (POST), verification/cases/{id} (GET — `.eq("entity_user_id", profileId)`), verification/cases/{id}/documents (GET/POST), verification/cases/{id}/documents/{documentId} (DELETE/GET).

**Why legitimate:** The route takes a path `{id}` for a resource the caller might not own, and **explicitly verifies ownership in the handler** before proceeding, with RLS as the backstop. This is the textbook defense-in-depth pattern the roadmap *recommends* — these routes already implement it.

**Evidence example** — `landlord/documents/route.ts:37`: fetches the `verification_cases` row, then `if (caseRow.entity_user_id !== profileId) return fail("unauthorized", "Not your verification case")`. RLS `verification_documents_insert_self` (`WITH CHECK uploaded_by = self_profile_id()`) is the backstop.

**Evidence example** — `verification/cases/[id]/documents/[documentId]/route.ts:40` (DELETE): after case-ownership check, explicitly `if (doc.uploaded_by !== profileId) return not_found` before performing the delete. The DB delete uses `serviceClient()` (because the RLS DELETE policy is officer-only), but the in-app `uploaded_by` check + `serviceClient().eq("uploaded_by", profileId)` together enforce ownership — service-role use is justified and doubly-scoped.

**Missing control: none.** Proposed remediation: **no change**.

### 5.4 Pattern D — Server-controlled storage path + own-profile write (LEGITIMATE; no change)

**Routes (1):** student/avatar (POST).

**Why legitimate:** Storage object path is server-generated as `${profileId}/${uuid}.${ext}` (matches `avatars_insert_owner` RLS); the `profiles` UPDATE is `.eq("id", profileId)`. `serviceClient()` is used for storage upload (documented reason: multipart cookie-timing friction), but the path is fully server-controlled — the caller cannot influence which object is written. Old-avatar cleanup is gated on `oldPath.startsWith(`${profileId}/`)`.

**Missing control: none.** Proposed remediation: **no change**.

### 5.5 Pattern E — App-layer ownership check present, but RLS blocks the write (NON-AUTHORIZATION functional bug)

**Routes (2):** agent/assignments/{id}/accept (POST), agent/assignments/{id}/reject (POST).

**Why the authorization is adequate:** Both routes fetch the assignment and verify `assignment.agent_user_id !== profileId → 404` + `status === "pending"` **before** the write. The authorization check is present and correct — this is NOT a missing-control gap.

**The functional bug (non-authorization):** The `property_agent_assignments` UPDATE RLS policy `assignments_update_landlord` (migration 0013c) only permits the **landlord** (`landlord_user_id = self_profile_id() AND owns_property(...)`) to UPDATE. There is **no agent-self UPDATE policy**. So when an agent calls accept/reject, the subsequent `.update(...)` matches zero RLS-visible rows and PostgREST returns no error — the route returns `ok({ accepted: true })` / `ok({ rejected: true })` **without modifying any row**. The assignment stays `pending`.

**This is a functional defect, not an authorization-control gap.** Remediation requires either a narrow agent-self UPDATE RLS policy OR a SECURITY DEFINER `accept_assignment`/`reject_assignment` RPC — both are **DB changes**, explicitly out of scope for API-3 (no migrations). Documented in §8.2 for separate authorization.

### 5.6 GAP-2 route 1 — `/api/v1/student/overview` (LEGITIMATE; intentional requireAuth)

**9 attributes:**
1. GET /api/v1/student/overview.
2. authenticated.
3. `requireAuth()` + `enforceRateLimit()`.
4. App-layer scoping: every query is `.eq("student_id"/"user_id"/"requester_id", profileId)` — profile, student_profile, favourites count, bookings, payment_attempts count, conversations count, reviews count, support_tickets count, notifications count.
5. Reads the caller's own dashboard aggregates; no cross-tenant access.
6. RLS authoritative on every table (own-row reads).
7. LEGITIMATE — own-row reads; `requireAuth` is sufficient because the data is the caller's own and RLS enforces it. (Adding `requireAccountActive` would 403 a suspended user from reading their own dashboard — arguably acceptable, but not a security requirement since RLS already scopes to own rows. See §7 for the optional-hardening note.)
8. Missing control: none.
9. No change needed. Optional: upgrade to `requireAccountActive()` for consistency with other student routes (behavior change: suspended users get 403 instead of their dashboard — needs product confirmation).

### 5.7 GAP-2 route 2 — `/api/v1/me/permissions` (LEGITIMATE; intentional requireAuth)

**9 attributes:**
1. GET /api/v1/me/permissions.
2. authenticated.
3. `requireAuth()`.
4. App-layer scoping: `.eq("user_id", profileId)` on `user_roles`; role/permission catalogue tables are public-read.
5. Reads the caller's own active roles + effective permission codes.
6. RLS authoritative on `user_roles` (own-row); catalogue tables intentionally public-read.
7. LEGITIMATE — **Phase 1 fix**: the route comment (lines 8–15) documents that it was deliberately changed from `requireAccountActive` to `requireAuth` because the former returned 403 for pending-verification users, blocking the dashboard shell from loading for newly registered users who hadn't verified email. Mutations are still gated per-endpoint via `requireAccountActive`/`requirePermission`.
8. Missing control: none. A suspended user can call this, but the returned data (own roles + permission codes) is nothing a suspended user shouldn't see — no internal security metadata, no other users.
9. No change needed. The `requireAuth` is intentional and documented; reverting it would regress the Phase 1 fix.

### 5.8 GAP-2 route 3 — `/api/v1/student/account/deletion-request` (NON-FUNCTIONAL; known schema gap)

**9 attributes:**
1. DELETE, GET, POST /api/v1/student/account/deletion-request.
2. authenticated.
3. `requireAuth()` + `enforceRateLimit()` (POST/DELETE).
4. App-layer: POST validates body (`reason` 10–1000 chars), calls `serviceClient().rpc("request_account_deletion", { p_reason })`; GET reads `account_deletion_requests` `.eq("user_id", profileId)`; DELETE calls `serviceClient().rpc("cancel_account_deletion", ...)`.
5. Only the caller may request/cancel their own account deletion (intended).
6. **Intended** authoritative boundary: SECURITY DEFINER RPCs `request_account_deletion`/`cancel_account_deletion` + RLS on `account_deletion_requests`. **Actual**: neither the RPCs nor the table exist.
7. **N/A — non-functional.** The `account_deletion_requests` table and both RPCs are **absent from all migrations and `database.types.ts`** (confirmed by repo-wide grep). The route references them via `serviceClient() as any`, so every call returns `internal_error` (PostgREST "function not found"). The route is a 500-on-invoke dead endpoint.
8. Missing control: the route is non-functional. The `requireAuth`-only + `serviceClient()` combination would be a concern *if* the RPCs existed without internal `self_profile_id()` checks — but since they don't exist, there is no live authorization gap, only a feature-completion gap.
9. **No change in this batch.** This is a **known, tracked, confirmed schema gap** — `API_FINAL_ACCEPTANCE_REPORT.md` §9.1 confirms it; scope plan §64 lists `account_deletion_requests` schema migration as a deferred item requiring separate authorization; `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 contains a complete DB-change proposal (table DDL, self-scoped RLS, lifecycle state machine, idempotency partial index, SECURITY DEFINER RPCs with audit logging, admin-read policy, migration file, 8 regression tests). Awaiting separate migration authorization. **Not a new urgent defect.**

---

## 6. Classification summary

### 6.1 Adequately protected (no change): 40 / 40 GAP-1+GAP-2 routes

| Pattern | Count | Verdict |
|---|---:|---|
| A — Own-row RLS self-scope | 20 | Legitimate; no change |
| B — SECURITY DEFINER RPC authorizes | 10 | Legitimate; no change |
| C — Explicit in-app ownership + RLS backstop | 6 | Legitimate (exemplary); no change |
| D — Server-controlled storage path | 1 | Legitimate; no change |
| E — App-layer ownership present, RLS write-blocked (functional bug) | 2 | Authorization adequate; functional bug is non-auth (see §8.2) |
| GAP-2 — intentional requireAuth (overview, me/permissions) | 2 | Legitimate; no change |
| **Subtotal adequately protected** | **41** | |
| GAP-2 — deletion-request (non-functional, known schema gap) | 1 | Non-functional; known; separate auth (see §5.8) |
| **Total** | **42** (38 GAP-1 + 2 GAP-2 + 2 GAP-1-overlap) | |

### 6.2 Genuine authorization gaps requiring remediation: **0**

No route was found that:
- operates on a non-owned resource without an app-layer ownership check, a SECURITY DEFINER RPC authorization, or RLS row-visibility; OR
- uses `serviceClient()` for a privileged DB write without an accompanying in-app ownership check; OR
- trusts a client-supplied role/permission/ownership/user-id (identity is always `getUser()`-derived); OR
- is public but should be authenticated (the 9 public routes are intentionally anonymous marketplace endpoints).

### 6.3 Ambiguous routes requiring Chief Engineer decision: **0**

No route's classification was ambiguous. The two `requireAuth`-only routes have documented intentional rationale (Phase 1 fix; own-row reads). The deletion-request route's status is already a documented known issue.

---

## 7. Proposed remediation plan

**Primary recommendation: no authorization remediation is required for GAP-1 or GAP-2.** The defense-in-depth architecture is already correct. The roadmap's Batch 3 premise ("add explicit app-layer checks to ~44 routes") is not supported by the current source.

The following are **optional** items the Chief Engineer may authorize separately. None are security gaps; none are in scope for this inventory-only batch.

### 7.1 Optional hardening (low value, behavior-change risk) — NOT recommended without product confirmation

- **Upgrade `/api/v1/student/overview` and `/api/v1/me/permissions` from `requireAuth` to `requireAccountActive`.** This would 403 suspended/pending users from reading their own dashboard. For `me/permissions` this **regresses the documented Phase 1 fix** (pending-verification users could no longer load the dashboard shell). For `overview` it's a consistency improvement but changes behavior for suspended users. **Recommend: leave as-is** — the `requireAuth` is intentional and the data is the caller's own.

### 7.2 Non-authorization findings (separate authorization required)

These were surfaced by the inventory but are **not authorization gaps**. Each requires its own authorization; none are in scope for API-3 Batch 3.

| # | Finding | Type | Severity | Fix requires | Tracked? |
|---|---|---|---|---|---|
| 1 | Dead `requirePermission` import in 6 support-ticket route files (agent+landlord+student `support/tickets/[id]/{,messages,reopen}`) | cosmetic | trivial | source-only (remove import) | new (this batch) |
| 2 | `agent/assignments/{id}/accept` + `/reject` silent no-op — `assignments_update_landlord` RLS has no agent-self UPDATE policy, so the agent's `.update(...)` matches 0 rows and the route returns `ok({accepted:true})` with no DB change | functional | medium | DB change (agent-self UPDATE policy OR SECURITY DEFINER `accept_assignment`/`reject_assignment` RPC) | new (this batch) |
| 3 | `/api/v1/student/account/deletion-request` non-functional — `account_deletion_requests` table + `request_account_deletion`/`cancel_account_deletion` RPCs absent from all migrations and `database.types.ts` | functional/schema | medium | DB migration (table + RPCs + RLS) | **known** — `API_FINAL_ACCEPTANCE_REPORT.md` §9.1; `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 has the proposal |
| 4 | `landlord/verification-cases` POST active-case check + insert is non-atomic (no unique constraint / `FOR UPDATE`); two concurrent POSTs could create two pending cases | race | low | DB change (unique partial index) | new (this batch) |
| 5 | `student/discover` `perPage` vs `q.perPage` inconsistency — legacy `per_page` alias makes the reported `perPage` diverge from the actual page window | functional | low | source-only | new (this batch) |
| 6 | `student/discover` sort branches all set the same DB `.order("published_at", { ascending: false })`; price sort applied only post-fetch | functional | trivial | source-only | new (this batch) |
| 7 | `verification/cases/[id]/documents` POST storage existence check uses `list({limit:100})` — >100 objects per case would miss a newly-uploaded object | functional edge | trivial | source-only | new (this batch) |

### 7.3 What is NOT recommended

- **Do NOT add `requirePermission` to the 38 GAP-1 routes.** Most are "manage my own data" operations where no permission code applies; the RPC/RLS authorization is correct. Adding a permission check would either (a) require inventing new permission codes for self-service operations (scope creep, DB change), or (b) be a no-op (the route already has `requireAccountActive`). This would violate the directive's "do not add redundant checks blindly where a route has a justified, explicit policy."
- **Do NOT add `requireAccountActive` to `me/permissions`** — it regresses the documented Phase 1 fix.
- **Do NOT migrate `agent/assignments` accept/reject to a SECURITY DEFINER RPC or add an agent-self UPDATE policy as part of API-3** — both are DB changes, explicitly out of scope.

---

## 8. Potential behavior changes and compatibility risks (if any remediation were applied)

Since no remediation is recommended, this section documents the risks *should* the Chief Engineer override and authorize any of the §7.2 items:

- **Item 1 (dead imports):** zero behavior change; pure lint cleanup. Safe.
- **Item 2 (agent accept/reject RLS):** fixing this changes observable behavior (assignments actually transition pending→approved/rejected). Any agent-assignment frontend/tests assuming the current silent-no-op would break. Requires coordination with the GAP-F3 agent-commission flow (`process-agent-commissions` cron reads assignment status). Regression tests: agent accepts pending assignment → row transitions; second agent → 404; landlord's `assignments_update_landlord` still works.
- **Item 3 (deletion-request schema):** completing the feature enables a currently-dead endpoint. The DB-change proposal in `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 includes 8 regression tests. No existing behavior to preserve (route is non-functional today).
- **Item 4 (verification-cases race):** adding a unique partial index could reject a currently-accepted concurrent second POST with a 23505 — the route's error handling would need to map it to `conflict`. Behavior change: rare concurrent double-submit now returns 409 instead of creating a duplicate.
- **Items 5–7:** source-only functional fixes; minimal risk; each needs its own regression test.

---

## 9. Verification (this batch)

| Gate | Command | Result |
|---|---|---|
| Inventory script (read-only) | `python3 scripts/batch3_authz_inventory.py` | 192 routes classified; counts cross-checked by independent grep |
| Subagent route review (read-only) | 2 parallel Explore agents read all 40 GAP-1+GAP-2 route files + migrations | 0 genuine authz gaps; all findings consistent |
| Deletion-request RPC absence | repo-wide grep for `request_account_deletion`/`cancel_account_deletion`/`account_deletion_requests` in `supabase/` + `database.types.ts` | confirmed absent; matches `API_FINAL_ACCEPTANCE_REPORT.md` §9.1 |
| Working tree (no source changes) | `git diff --name-only` | **0 tracked changes** (inventory-only batch) ✓ |
| Whitespace | `git diff --check` | clean (rc=0) ✓ |
| TypeScript | `tsc --noEmit` | 0 errors ✓ |
| ESLint | `eslint .` | 0 errors ✓ |
| Secret scan | grep inventory script + JSON output | clean (no credentials) ✓ |

### 9.1 Skipped tests / limitations (recorded per directive §6)

- **No Vitest run this batch.** The inventory is read-only static analysis; no source changed, so the existing 593/33skip/0fail baseline (Batch 2) is unaffected. Running the full suite would only re-confirm the baseline and consume budget without adding information.
- **No live database verification.** Confirming RPC behavior (e.g. that `add_ticket_message` raises `'Not authorized'` for a foreign user) requires a live TEST Supabase — out of scope (no live operations, per directive). The RPC behavior was instead verified by reading the SECURITY DEFINER function bodies in the migrations.
- **No HTTP integration suites.** Same constraint as prior batches (would create real bookings/payments). Not applicable to an inventory-only batch.
- **Inventory script is local-only.** `scripts/batch3_authz_inventory.py`, `scripts/batch3_authz_inventory.json`, and `scripts/batch3_inventory_stdout.txt` are untracked tooling artifacts, **not staged** in the commit (per directive "stage only the explicitly approved documentation files"). They remain in the working tree for re-runs.

---

## 10. Files changed (this batch)

### 10.1 New documentation (staged + committed)

| File | Purpose |
|---|---|
| `docs/api/API_3_BATCH_3_AUTHORIZATION_INVENTORY.md` | This report. |

### 10.2 Updated documentation (staged + committed)

| File | Change |
|---|---|
| `docs/api/API_3_SCOPE_AND_IMPLEMENTATION_PLAN.md` | §5 Batch 3 status updated to "INVENTORY DONE — 0 genuine gaps"; §9 authorization state updated. |
| `docs/api/API_PROGRAMME_STATUS.md` | New §16 documenting API-3 Batch 3 inventory completion + findings. |

### 10.3 NOT staged (local-only tooling, per directive)

- `scripts/batch3_authz_inventory.py` — read-only inventory extractor.
- `scripts/batch3_authz_inventory.json` — machine-readable inventory output.
- `scripts/batch3_inventory_stdout.txt` — captured stdout.

### 10.4 Excluded (per directive)

- `.env.local` — gitignored, mode `0600`, never staged.
- `scripts/gap_f3_*` — local-only probes, untracked, unchanged.
- **No source-code changes** — inventory/planning only.

---

## 11. Conclusion and recommendation

The API-3 Batch 3 inventory is **complete**. Against the current source (192 routes), the roadmap's GAP-1 (38 routes) and GAP-2 (2 routes, down from 6) contain **0 genuine authorization gaps**. Every route has a legitimate authorization story: RLS self-scope, SECURITY DEFINER RPC authorization, or explicit in-app ownership checks. The defense-in-depth architecture is already correct.

**Recommendation to the Chief Engineer:**

1. **Close GAP-1 and GAP-2 as "verified adequate — no remediation required."** The roadmap's Batch 3 implementation work is not needed.
2. **Reallocate Batch 3 effort** to one of: (a) the §7.2 non-authorization findings (each needs its own authorization; items 1, 5, 6, 7 are source-only and low-risk), (b) API-3 Batch 4 (GAP-7 `security-drift` cleanup — code-only, pending the approach-confirmation per scope plan §137), or (c) API-3 Batch 5 (coverage push — test-only).
3. **Separately authorize** the `account_deletion_requests` schema migration (item 3) — the proposal in `API_1C_BATCH_3_IMPLEMENTATION_REPORT.md` §6 is complete and sound; it completes a currently-dead endpoint.
4. **Separately authorize** the `agent/assignments` accept/reject RLS fix (item 2) — a DB change (agent-self UPDATE policy or SECURITY DEFINER RPC) that fixes a real functional defect where agent accept/reject is a silent no-op.

**No urgent security defect was found.** The deletion-request non-functionality is a known tracked issue, not a new vulnerability. Stopping for Chief Engineer review. **No remediation will be implemented without a separate authorization.**

---

*End of API-3 Batch 3 inventory report. Inventory and planning only — no source-code changes, no schema/RLS/migration/credential changes, no live side-effecting operations. Stopping for Chief Engineer review.*

---

## 12. Chief Engineer adjudication (2026-12-02) and five-pattern classification

**Decision.** The Chief Engineer adjudicated the GAP-1 definitional tension
raised by the consolidated final acceptance audit (25 of the 40 inventoried
routes are "RLS-only" by the audit's strict definition — no explicit in-app
ownership comparison, no RPC delegation, relying on `requireAuth`/
`requireAccountActive` + RLS row-visibility + a redundant `.eq(user_id,
profileId)` belt-and-braces).

> Legitimate own-row access protected by authenticated identity,
> self-scoped queries, and verified RLS can satisfy the security objective
> without redundant application-level ownership comparisons.

A route is therefore **compliant** with the GAP-1 exit criterion
("0 RLS-only routes without app-layer check") when **all five** of the
following hold:

1. **Identity from the session.** The caller's `profileId` is derived from
   `getUser()` / `requireAuth()` / `requireAccountActive()` — never from a
   client-supplied body, query, or header value.
2. **Self-scoped query.** Every read/write is constrained to the caller's
   own record via `.eq("user_id"|"entity_user_id"|"requester_id"|"id",
   profileId)` (or the equivalent) on the typed (RLS-respecting) client.
3. **RLS independently enforces the boundary.** The target table has an
   RLS policy that re-scopes to `self_profile_id()` (e.g.
   `favourites_self`, `verification_cases_select_self_or_officer`,
   `support_tickets_select`). RLS is the authoritative boundary; the
   `.eq(...)` is defense-in-depth.
4. **No service-role bypass.** The route does not use `serviceClient()` to
   read/write the protected table, OR where it does (e.g. audit logging,
   the account-deletion RPCs), the operation is itself self-scoped or
   append-only and does not expose another user's data.
5. **No trusted client identity/ownership.** No `body.user_id`,
   `body.owner_id`, or path-derived identity is used in place of the
   session-derived `profileId`.

### 12.1 Five-pattern classification (supersedes §6.1's "adequately protected" framing)

| Pattern | Count (of 40) | Definition | Compliant? |
|---|---:|---|---|
| **A — Own-row RLS protection** | 25 | `requireAuth`/`requireAccountActive` + self-scoped `.eq(user_id, profileId)` + RLS self-scope policy; no explicit in-app ownership comparison; no RPC. | **Yes** (adjudication) — meets all five criteria above. |
| **B — Explicit application ownership check** | 7 | The route fetches the resource and explicitly compares `row.entity_user_id !== profileId` (or equivalent) before proceeding, with RLS as the backstop. | **Yes** (exemplary defense-in-depth). |
| **C — RPC-enforced authorization** | 7 | The route delegates to a `SECURITY DEFINER` RPC that calls `self_profile_id()` + `is_account_active()` and raises `'Not authorized'`/`'Not your case'`/`'Not your assignment'`. | **Yes** — the DB is the authoritative boundary. |
| **D — Mixed** | 1 | `verification/cases/[id]`: APP-CHECK on GET, RPC-AUTHZ on PATCH. | **Yes.** |
| **E — Genuinely unprotected** | 0 | Operates on a non-owned resource without an app-layer check, RPC authorization, or RLS row-visibility; OR trusts a client-supplied identity/ownership value. | n/a — none found. |

(The earlier §5.5 "Pattern E — RLS write-blocked functional bug" label for
the agent accept/reject routes is **superseded**: migration 0116 moved those
two routes to Pattern C via the `accept_assignment`/`reject_assignment`
SECURITY DEFINER RPCs. The functional-no-op bug is fixed.)

### 12.2 GAP-2 — the two `requireAuth`-only routes

Both `/api/v1/me/permissions` and `/api/v1/student/overview` use
`requireAuth()` (not `requireAccountActive`) by documented intentional
design (Phase-1 dashboard-shell fix; own-row reads). Both meet all five
adjudication criteria. A suspended/pending user reading their own dashboard
aggregates / own roles+permissions is not an authorization violation.
**No change required.** The relaxation should be recorded as an explicit
risk decision (it currently lives only as an inline code comment) — tracked
as a documentation follow-up, not a security defect.

### 12.3 Net result

- **Genuine authorization gaps: 0.**
- **GAP-1 exit criterion: met** under the adjudication (no genuinely
  unprotected route; own-row RLS protection is compliant).
- **GAP-2 exit criterion: met** (both `requireAuth`-only routes are
  intentional and safe; the account-deletion schema gap remains a separate
  deferred DB-change authorization, not an authorization-control defect).
- **No redundant `requirePermission`/`requireAccountActive` was added** to
  the 25 Pattern-A routes — doing so would either be a no-op (the route
  already calls `requireAccountActive`) or would invent new permission
  codes for self-service operations (scope creep + DB change, out of scope).
