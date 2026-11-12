# 08 — Implementation Progress

**Last updated:** 2026-11-09 (UTC)

Status legend: ✅ Done · 🔄 In progress · ⏳ Not started · ⛔ Blocked

---

## Phase 0 — Environment & safety ✅
- Repo/git state verified.
- TEST Supabase project confirmed (`mmepornkpjfuvsmbzrlg`).
- No PROD credentials in environment; PROD physically unreachable.
- `scripts/db/db_connect.py` safety guard (DSN-ref gate + PROD-marker refusal + live re-check).

## Phase 1 — Codebase & database audit ✅
- Authoritative TEST DB inventory (`test_inventory.json`): 76 base tables, 2 views, 54 enums, 99 functions, 36 triggers, 195 policies, 273 indexes, 4 storage buckets.
- 76-vs-78 discrepancy reconciled (76 tables + 2 views).
- `pg_dump` 17.11 backup produced (`test_schema_pgdump.sql`).
- Backup restore-validated into disposable local PG 17 — all application objects reproduce.
- Deliverables: `01-codebase-and-database-audit.md`, `backup-validation-report.md`, `02-test-database-reset-plan.md`.

## Phase 2 — Controlled TEST database reset ✅ COMPLETE
- Reset plan approved (GO) and executed 2026-11-09.
- **231 destructive operations committed** in a single transaction: 76 tables + 2 views + 99 functions + 54 enums dropped (CASCADE removed 36 triggers, 195 policies, 273 indexes, 307 constraints, 1,554 grants).
- Supabase infrastructure fully preserved: auth.users (36), storage buckets (4), extensions (5), 8 Supabase schemas, 5 roles, `netlodge_internal`.
- Clean migration baseline established: `supabase/migrations/0000_reset_baseline.sql` applied; `supabase_migrations.schema_migrations` records the baseline.
- Full verification suite passed (connectivity, schema inventory, extensions, auth, storage, grants, migration tracking, read/write test).
- Deliverables: `02-test-database-reset.md`, `05-database-schema.md`, `10-remaining-risks.md`, `reset_test_db.py`, `reset_report.json`.

## Phase 3 — Remove legacy API architecture ⏳
(Legacy API routes already removed from repo in prior cleanup. Remaining: retire dead `src/lib/supabase/*-service.ts` modules tied to old schema — deferred to the implementation phase that replaces them.)

## Phase 4 — Remove legacy role dashboards ⏳
(Legacy dashboards already removed from repo in prior cleanup. Remaining: dead `src/components/admin/*` — deferred.)

## Phase 3 — New database schema & relationship architecture ✅ COMPLETE
- Complete target architecture designed and documented (`03-new-architecture.md`): ERD (Mermaid), 30-domain coverage, naming conventions, financial rules preserved (5.5% service fee, 10% finding fee rules, kobo storage, immutable ledger, two-person approval), security design.
- Foundational schema implemented: 11 ordered migrations (0000 baseline + 0001–0010).
- Applied to TEST (`mmepornkpjfuvsmbzrlg`): 34 tables, 18 enums, 122 constraints, 112 indexes, 12 triggers.
- Roles + permissions seeded: 10 roles, 55 permissions, 67 role-permission mappings.
- Schema tests: 38 passed, 0 failed (multi-role, multi-property, multi-unit, property-specific agent assignment with expired/revoked/duplicate/self-assignment enforcement, referral capability without exclusive role, kobo precision, FK/check/unique enforcement, audit append-only).
- Deferred financial/communication/admin tables designed but NOT created.
- Deliverables: `03-new-architecture.md`, updated `05-database-schema.md`, `08`, `10`; `apply_migrations.py`, `schema_test.py`.

## Phase 4 — Identity, authentication, RBAC, centralized authorization & DB security ✅ COMPLETE
- Reviewed 0011 (profile provisioning) + 0012 (authorization helpers) — sound, no defects.
- Applied 6 Phase 4 migrations to TEST: 0011 (profile trigger + backfill), 0012 (8 SECURITY DEFINER helpers), 0013a/b/c (RLS on all 34 tables, 99 policies), 0014 (least-privilege grants + EXECUTE restrictions).
- RLS enabled on all 34 tables. Broad default grants revoked; anon gets SELECT on 15 public-read tables only; authenticated DML (RLS-governed); service_role ALL (server-side).
- 36 profiles backfilled from auth.users. 17 migrations tracked.
- Centralized server-side authorization module: `src/lib/auth/authorization.ts` (requireAuth, requireAccountActive, requirePermission, requirePropertyOwnership, requireActiveAssignment, requireRole, authErrorResponse).
- Security tests: 33 passed / 0 failed (RLS tested via SET LOCAL role + JWT claims; key acceptance: agent A reads Prop A, denied Prop B management + private data; suspended denied; escalation blocked). Phase 3 regression: 39 passed / 0 failed.
- Deliverables: `04-identity-and-authorization.md`, updated `05`/`08`/`10`.

## Phase 5.5 — Admin API vertical slice ✅ COMPLETE
- 10 admin API endpoints: overview, users GET/GET[id]/PATCH[id]/status, verification cases GET/GET[id], approve/reject/request-correction, evidence download, audit-logs.
- Verification review workflow: approve/reject/correction with self-review prevention, duplicate prevention, decision history, role-profile status update.
- Evidence access: 60s signed download URLs from private verification-evidence bucket.
- Audit logs: admin.audit.read permission-gated, append-only.
- HTTP integration tests: 18/0 (auth boundaries, self-review, approve/reject/correction, audit access).
- Regression: 286/0 across 15 suites. Typecheck clean. 30 migrations.

## Phase 5.4 — Verification API vertical slice ✅ COMPLETE
- 8 verification API endpoints: overview, requirements, cases GET/POST/GET[id]/PATCH[id], documents GET/POST/GET[id]/DELETE[id].
- Private evidence in Supabase Storage (verification-evidence bucket, private). Signed upload URLs. Signed download URLs (60s expiry).
- Cross-user IDOR denied. Case ownership enforced via RLS. Duplicate submission prevented.
- Resubmission only from rejected/resubmission_required status.
- HTTP integration tests: 21/0 (real server + Storage upload + cross-user denial).
- Regression: 268/0 across 14 suites. Typecheck clean. 30 migrations.

## Phase 5.3 — Agent API vertical slice ✅ COMPLETE
- 9 agent API endpoints: profile GET/PATCH, overview, assignments GET/GET[id], properties GET/GET[id], units GET/GET[unitId], account.
- Authorization: requireActiveAssignment(propertyId) — checks approved + not expired + not revoked. Cross-property denied. Expired/revoked denied. IDOR denied.
- No service-role for reads. Rate-limited. Audit-logged.
- HTTP integration tests: 21/0 (real server + auth + cross-agent IDOR + expired assignment + cross-property unit).
- Regression: 247/0 across 13 suites. Typecheck clean. 30 migrations.

## Phase 5.2.3 — Landlord media completion & security closure ✅ COMPLETE
- Migration 0027: deletion_status column (active/pending_deletion) on image tables + reconcile function.
- Unit image endpoints implemented (5): GET/POST(upload-auth)/POST(register)/PATCH/DELETE — same Cloudinary pattern as property images.
- Reliable deletion lifecycle: mark pending → delete Cloudinary → delete DB row. Idempotent re-delete (204). Pending deletion retryable via reconcile function.
- TypeScript ArrayBufferLike error FIXED (Uint8Array wrapper in test Blob).
- Migration 0026 grants independently verified: anon=SELECT only, authenticated DML (RLS-enforced), service_role ALL.
- Unit image HTTP tests: 15/15 with real Cloudinary (upload, register, list, cross-landlord, wrong property/unit, deletion, idempotent re-delete).
- Regression: 233/0 across 12 suites. Typecheck clean. 30 migrations.

## Phase 5.2.2 — Cloudinary image management ✅ COMPLETE
- Migration 0025: Cloudinary columns on property_images/unit_images (cloudinary_public_id, format, width, height, bytes, uploaded_by; storage_path nullable).
- Migration 0026: Restore DELETE grant on image tables (0017 had revoked it; RLS policy enforces ownership).
- Cloudinary signed upload + Admin API verification + metadata registration.
- Property image endpoints: GET/POST(upload-auth)/POST(register)/PATCH/DELETE — all with ownership enforcement + rate limiting.
- HTTP tests: 17/17 with real Cloudinary (upload, register, list, patch, cross-landlord, SVG rejection, deletion).
- Regression: 218/0 across 11 suites. 29 migrations.

## Phase 5.2.1 — Landlord security closure ✅ COMPLETE
- Migration 0023: replaced has_permission(auth.uid()) with has_permission(self_profile_id()) in 46 RLS policies — the canonical identity fix.
- Migration 0024: transactional create_property_with_ownership RPC — atomic property+ownership creation, eliminates service-role workaround.
- POST /landlord/properties now uses the RPC via user-scoped typed client (no service-role).
- Facilities endpoints implemented (GET/POST/DELETE for property facilities).
- database.types.ts regenerated (989 lines, includes new RPC).
- Regression: 201/0 across 10 suites. Typecheck clean. 27 migrations.

## Phase 5.2 — Landlord API vertical slice ✅ COMPLETE
- 10 landlord API endpoints: profile GET/PATCH, overview, properties GET/POST/GET[id]/PATCH[id], units GET/POST/GET[id]/PATCH[id], verification-status.
- Migration 0021: fix has_permission/is_account_active auth.uid() resolution (77 RLS policies fixed).
- Migration 0022: block direct authenticated INSERT on property_ownerships (security fix — closes ownership escalation).
- Property creation: service-role client (after authorization) for atomic property+ownership creation.
- Rate limiting wired into all landlord endpoints (mutations fail-closed, reads fail-open).
- HTTP integration tests: 20/0 (real server + auth + cross-landlord IDOR + mass-assignment + unit CRUD).
- Regression: 201/0 across 10 suites. Typecheck clean.

## Phase 5.1.1 — security closure: audit probe repair + distributed rate limiting ✅
- Audit probe REPAIRED: root cause was cross-section `rollback to sp` rolling away fixtures + role not reset to postgres before fixture creation. Now 7/7 PASS, runs to completion.
- Distributed rate limiting IMPLEMENTED: @upstash/ratelimit + @upstash/redis (REST API). Wired into all 8 Student API operations (3 mutations fail-closed 10/min + 5 reads fail-open 60/min). Keyed by (profileId, endpoint). Verified with real Upstash Redis: 7/7 rate-limit tests pass.
- Rate-limit test: 7/7 (real Redis; 10 allowed, 5 denied 429, Retry-After, no leak, independent per-user/per-endpoint, no mutation after rejection).
- Full regression: 181/0 across 9 suites.

## Phase 5.1 closure — favourites uniqueness + concurrency + rate-limit audit ✅
- Migration 0020: partial unique indexes (property-level + unit-level) — DB-enforced.
- Concurrency test: 6/6 (5 simultaneous POSTs -> one 201, four 409, one row).
- HTTP test isolation: 17/0 on two consecutive runs.
- Rate-limiting: enforceRateLimit() exists but NOT called in any route — NOT production-ready for mutations.
- Regression: 167/0 + concurrency 6/0 = 173/0.

## Phase 5.1 — Student API vertical slice ✅ COMPLETE
- Regenerated `database.types.ts` from TEST schema (986 lines, 34 tables + 18 enums) via `supabase gen types`.
- Typed server client: `src/lib/supabase/typed-server.ts` (`createTypedClient<Database>()`).
- Rate-limit abstraction: `src/lib/api/rate-limit.ts` (interface + in-memory dev limiter; production needs Upstash Redis).
- 8 Student API endpoints: GET/PATCH profile, GET overview, GET/POST/DELETE favourites, GET account, GET discover — all typed, RLS-enforced, mass-assignment-protected.
- HTTP integration tests: 17/0 (real Next.js dev server + Supabase auth + HTTP requests).
- Full regression: 167/0 across 7 suites. Typecheck clean.
- Deliverables: `16-student-api-design.md`, updated `08`/`10`.

## Phase 5.0 — API architecture & authorization foundation ✅ COMPLETE
- Migration 0019: trusted `log_audit_event` SECURITY DEFINER function (resolves M1 audit pollution — authenticated can only log user-level events; privileged events require service_role; direct INSERT blocked).
- API shared modules: `src/lib/api/{errors,response,validation,service-client}.ts` (response contract, error codes, Zod validation, server-only service-role client).
- Extended `src/lib/auth/authorization.ts` with `requireStorageUploadAuthorization` (resolves M3 storage path-binding — validates specific property).
- 7 representative API routes under `/api/v1/`: me, me/permissions, student/profile, landlord/properties, agent/assignments, verification/cases, admin/overview — all enforce resource-level authorization via RLS + helpers.
- Typecheck clean. Tests: 150/0 across 6 suites (incl. new api_authorization_test 13/0).
- Deliverables: `15-api-architecture-and-authorization.md`, updated `08`/`10`.

## Phase 5 — Establish new architecture ⏳
## Phase 6 — Identity & authorization foundation ✅ (done as Phase 4)

### Milestone 1A — Identity ⏳
### Milestone 1B — Authorization ⏳
### Milestone 1C — Anonymous public marketplace ⏳
### Milestone 1D — Student dashboard ⏳
### Milestone 1E — Landlord/agent assignment foundation ⏳

## Phase 7 — First implementation milestone ⏳
## Phase 8 — Database & API security ⏳
## Phase 9 — Testing & verification ⏳
## Phase 10 — Documentation ⏳ (partial — audit/reset/validation docs done)
## Phase 11 — Git & final delivery ⏳

---

## Current state of the TEST database

| | After Phase 2 | After Phase 3 | After Phase 4 |
|---|---|---|---|
| public base tables | 0 | 34 | 34 |
| public enums | 0 | 18 | 18 |
| public constraints | 0 | 122 | 122 |
| public indexes | 0 | 112 | 112 |
| public triggers | 0 | 12 | 14 (+2 auth.users triggers) |
| RLS-enabled tables | 0 | 0 | **34** |
| RLS policies | 0 | 0 | **99** |
| SECURITY DEFINER funcs | 0 | 0 | **9** |
| profiles rows | 0 | 0 | **36** (backfilled) |
| roles seeded | 0 | 10 | 10 |
| permissions seeded | 0 | 55 | 55 |
| role_permissions | 0 | 67 | 67 |
| grants to anon | — | — | 15 (SELECT only) |
| grants to authenticated | — | — | 127 (DML, RLS-governed) |
| Supabase Auth users | 36 | 36 | 36 |
| storage buckets | 4 | 4 | 4 |
| extensions | 5 | 6 | 6 |
| migrations tracked | 1 | 11 | 17 | 22 | 29 → **30** → **32** (Phase 5.6) |

**Phase 4 is complete and verified.** RLS enforced on all 34 tables; least-
privilege grants applied; centralized authorization module + 33 security tests
pass. Awaiting review before Phase 5.

---

## Phase 5.6 — Admin Role & Permission Management API ✅ COMPLETE

- **Migrations 0028 + 0029 applied** to TEST (`mmepornkpjfuvsmbzrlg`):
  - 2 new permissions (`admin.roles.assign_root`, `admin.roles.revoke_root`),
    mapped only to `root_admin`.
  - Unique partial index `user_roles_one_active_per_role_idx` — atomic DB-level
    duplicate-assignment prevention.
  - 3 SECURITY DEFINER RPCs: `assign_role`, `revoke_role`, `resubmit_verification_case`.
  - RLS tightening: 6 over-permissive write policies dropped on
    `roles` / `permissions` / `role_permissions` / `user_roles` / `user_permissions`;
    direct INSERT/UPDATE/DELETE grants revoked from `authenticated`.
  - CHECK constraint `user_roles_revoked_consistent_check` (NOT VALID).
- **7 API endpoints** under `/api/v1/admin/`:
  - `GET /roles`, `GET /roles/[id]`, `GET /roles/[id]/permissions`,
    `GET /permissions`, `GET /users/[id]/roles`, `POST /users/[id]/roles`,
    `DELETE /users/[id]/roles/[roleId]`.
- **Phase 5.4 resubmission workaround replaced**: the
  `/api/v1/verification/cases/[id]` PATCH endpoint now calls the new
  `resubmit_verification_case` RPC instead of using the service-role client.
  Applicant UPDATE policy on `verification_cases` was NOT broadened.
- **Authorization helper added**: `requirePermissionAnyOf(...perms)` in
  `src/lib/auth/authorization.ts` — coarse check at the route layer; the
  fine-grained per-target check is enforced inside the SECURITY DEFINER RPC.
- **Privilege-escalation safeguards verified:**
  - Self-assignment / self-revocation forbidden.
  - root_admin assignable/revocable only by another root_admin.
  - Last active root_admin protected.
  - Duplicate active assignments prevented (RPC pre-check + unique partial index).
  - Audit records append-only; actor session-derived; body spoofing rejected
    by strict Zod schema.
- **Tests:** 63 new HTTP-level checks in `scripts/tests/http-role-mgmt.test.ts`
  + full regression 356/356 across 16 suites (schema_test, security_test,
  audit_probe, remediation_test, post_remediation_audit, api_authorization_test,
  http-student-api, http-landlord-api, http-landlord-images, http-unit-images,
  http-agent-api, http-verification-api, http-admin-api, favourites-concurrency,
  rate-limit, http-role-mgmt).
- **Typecheck clean. Lint clean on all Phase 5.6 files.**
- **PAYOUTS_ENABLED remains false.** No payment / payout functionality
  introduced.
- Deliverables: `docs/rebuild/22-phase-5-6-role-mgmt-api.md`,
  `scripts/db/phase56_audit.py`, `scripts/tests/run-phase56-regression.sh`.

**Current totals (post-Phase-5.6):** 32 migrations, 34 tables, 57 permissions,
12 SECURITY DEFINER functions, 356/356 regression checks passing.

---

## Phase 5.7 — Public Website Migration & Property Discovery API ✅ COMPLETE

- **Migration 0030 applied** to TEST (`mmepornkpjfuvsmbzrlg`):
  - Added nullable `slug` columns to `properties` and `universities` with
    unique partial indexes (preserves existing `/properties/[slug]` and
    `/universities/[slug]` URLs).
  - **Phase 5.6 carry-forward fix:** hardened `revoke_role()` against
    concurrent last-root-admin removal by adding `SELECT ... FOR UPDATE`
    on all active root_admin rows before the count decision. Closes a
    TOCTOU vulnerability where two concurrent revoke_role() calls could
    both see count=2 and both commit, leaving zero root_admins.
- **Public discovery API (5 endpoints under `/api/public/`):**
  - `GET /properties` — paginated listing with search, university/state/city/
    neighbourhood/property-type/price/facility filters, sort.
  - `GET /properties/[slug]` — published property detail; 404 (concealed)
    for hidden statuses.
  - `GET /properties/[slug]/units` — public units; cross-property leak
    prevented; unit status exposed for accurate availability.
  - `GET /universities` — list with search + listing counts.
  - `GET /locations` — state/city/neighbourhood hierarchy with parent-child
    filtering.
  - `/api/public/pricing` deferred (no authoritative public pricing source;
    the booking engine will introduce a pricing RPC).
- **Data layer migrated:**
  - `src/lib/supabase/property-server.ts` — full rewrite; uses typed cookie
    client (no service-role); adapters preserve the legacy
    `PropertyWithRelations` shape so existing UI components render without
    source changes.
  - `src/lib/supabase/property-service.ts` (client) — full rewrite; uses
    anon client + RLS; booking fns are stubs returning clear "not available"
    errors (booking engine is out of scope per §16).
  - `src/app/sitemap.ts` — rewritten for new schema.
- **Shared query module:** `src/lib/public/property-queries.ts` is the
  single source of truth for discovery queries — both Server Components
  and the `/api/public/*` endpoints import from it.
- **Cloudinary URL builder:** `src/lib/cloudinary/url.ts` generates
  delivery URLs from `cloudinary_public_id` with `q_auto,f_auto` transforms.
  Safe for both server and client use.
- **Seed data:** `scripts/db/seed_public_discovery.py` creates 1 state,
  1 city, 2 neighbourhoods, 1 university (UNILAG), 1 verified landlord,
  3 published properties (with Cloudinary image metadata), 3 hidden
  properties (draft/suspended/rejected/unpublished), 9 units across
  published properties (mix of available/held/occupied/maintenance/off_market).
- **Visibility rules enforced by RLS** (already in place from Phase 4):
  - `properties_select_published_anon` — only `status='published'`
  - `units_select_published_anon` — only units of published properties
  - `property_images` / `unit_images` / `property_facilities` /
    `unit_facilities` — only for published properties
- **Tests:** 71 new HTTP-level checks in `http-public-discovery.test.ts`
  + full regression 427/427 across 17 suites.
- **Typecheck clean. Lint clean on all Phase 5.7 files.**
- **PAYOUTS_ENABLED remains false.** No booking / payment / payout
  functionality introduced.
- Deliverables: `docs/rebuild/23-phase-5-7-public-discovery.md`,
  `scripts/db/seed_public_discovery.py`, `scripts/db/phase57_schema_audit.py`,
  `scripts/tests/run-public-discovery-tests.sh`.

**Current totals (post-Phase-5.7):** 33 migrations, 34 tables, 57 permissions,
12 SECURITY DEFINER functions (revoke_role updated), 427/427 regression
checks passing.

---

## Phase 6 — Booking Engine Vertical Slice ✅ COMPLETE

- **Migrations 0031 + 0032 + 0033 applied** to TEST (`mmepornkpjfuvsmbzrlg`):
  - 8 new booking tables: bookings, booking_items, booking_cost_breakdowns,
    booking_status_history, booking_cancellations, booking_checkins,
    booking_checkouts, booking_idempotency_keys.
  - 3 new enums: booking_status, booking_status_source, rental_period.
  - 6 new audit_event_type values: booking.created, booking.cancelled,
    booking.checked_in, booking.checked_out, hold.created, hold.expired.
  - 7 new permissions mapped to student/landlord/agent roles.
  - 6 SECURITY DEFINER RPCs: get_booking_pricing, create_booking,
    cancel_booking, landlord_check_in, landlord_check_out, expire_hold.
  - RLS on all 8 booking tables (SELECT-only for authenticated/anon;
    no INSERT/UPDATE/DELETE policies — all writes via RPCs).
  - Append-only UPDATE trigger on booking_status_history.
  - booking_reference_seq for NL-YYYY-NNNNNN references.
- **API endpoints (10):**
  - Student: GET /bookings, POST /bookings, GET /bookings/[id],
    POST /bookings/[id]/cancel.
  - Landlord: GET /bookings, GET /bookings/[id],
    POST /bookings/[id]/check-in, POST /bookings/[id]/check-out.
  - Agent (read-only): GET /bookings, GET /bookings/[id].
- **Double-booking prevention:** SELECT ... FOR UPDATE on units row + overlap
  count inside the same transaction. Expired holds (hold_expires_at <= now())
  are excluded from availability even before the worker runs.
- **Idempotency:** Idempotency-Key header + booking_idempotency_keys table.
  Same key + same payload → returns existing booking. Same key + different
  payload → 409 conflict.
- **Cost snapshot:** immutable; rent from unit, service_fee = 5.5%, finding_fee
  = 10%, legal/caution from unit. Referral eligibility checked (status='qualified').
- **Lifecycle:** pending_payment → cancelled (student) / expired (worker).
  confirmed state NOT reachable in Phase 6 (Phase 7 payment webhook only).
- **Concurrency test:** 5 parallel bookings on same unit → exactly 1 success,
  4 conflicts. Different units independently bookable.
- **Tests:** 44 new HTTP-level checks + full regression 471/471 across 18 suites.
- **Typecheck clean. Lint clean on all Phase 6 files.**
- **PAYOUTS_ENABLED remains false.** No payment/commission/payout functionality.
- Deliverables: `docs/rebuild/24-phase-6-booking-engine.md`,
  `scripts/tests/http-booking-api.test.ts`, `scripts/tests/run-booking-tests.sh`.

**Current totals (post-Phase-6):** 36 migrations, 42 tables, 64 permissions,
18 SECURITY DEFINER functions, 471/471 regression checks passing.
