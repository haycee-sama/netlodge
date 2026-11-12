# 10 — Remaining Risks

**Last updated:** 2026-11-09 (UTC, post Phase 4 (RLS + authorization))

Risk severity: 🔴 high · 🟠 medium · 🟡 low

---

## ✅ H1 — RESOLVED (Phase 4.2, migration 0015): anon EXECUTE revoked on all 9 helpers

An anonymous (unauthenticated) user can call all 8 authorization helper
functions (`has_permission`, `has_role`, `owns_property`, `is_account_active`,
`is_verified`, `has_active_assignment`, `can_manage_property`,
`self_profile_id`) with arbitrary user IDs — learning any user's roles,
permissions, property ownership, assignment state, and account status. This is a
targeted-attack enabler (identify super_admins, finance_admins, property
owners). Root cause: 0014 revoked EXECUTE from PUBLIC but `anon` retains it.
**Resolved:** migration 0015 revoked EXECUTE from anon on all 9 functions; verified denied (remediation_test 8/8, audit_probe 4/4). See `13-phase-4-security-remediation.md`.

## ✅ M1 — RESOLVED (Phase 5.0, migration 0019): trusted log_audit_event function

The `audit_logs_insert_any` policy has `WITH CHECK (true)`. An authenticated
user can forge an audit entry with `actor_user_id` set to any *existing* profile
(FK blocks non-existent ids). **Resolved:** migration 0019 replaced direct INSERT with `log_audit_event` SECURITY DEFINER function — actor derived from auth.uid() (authenticated) or explicit (service_role); event-type enum + user-level-only restriction for authenticated; direct INSERT policy dropped. Verified: authenticated cannot log privileged events; service_role can with explicit actor.

## ✅ M2 — RESOLVED (Phase 4.2, migration 0017): DELETE revoked on 29 sensitive tables

`authenticated` holds DELETE on profiles, user_roles, user_permissions,
user_status_history, audit_logs, verification_decisions/cases/documents,
property_ownerships, property_agent_assignments, role profiles, referrals.
RLS blocks actual rows (no matching DELETE policy), but grants are not
least-privilege. **Resolved:** migration 0017 revoked DELETE from authenticated on 29 sensitive tables; retained on favourites + notification_preferences (legitimate self-service).

## ✅ Storage object-path property binding — RESOLVED (Phase 5.0)

**Resolved:** `requireStorageUploadAuthorization(propertyId, bucket)` in `src/lib/auth/authorization.ts` validates the user can manage the SPECIFIC property via `can_manage_property`. Call server-side before generating upload URLs. Verified: agentA↔propA=true, agentA↔propB=false.

## ✅ RLS has_permission(auth.uid()) RESOLVED (Phase 5.2.1, migration 0023)

RLS policies that call has_permission(auth.uid(), ...) have a resolution issue
via PostgREST (works in psycopg2 but fails via the Supabase REST API).
**Resolved:** migration 0023 replaced has_permission(auth.uid()) with
has_permission(self_profile_id()) in 46 RLS policies. Migration 0024 created a
transactional RPC that eliminates the service-role workaround. Property creation
now uses the user-scoped typed client via the RPC.

## ✅ Image management COMPLETE (Phase 5.2.2 + 5.2.3)

Property AND unit image management fully implemented with Cloudinary. Signed
upload, Admin API verification, reliable deletion (pending_deletion state),
cover management, ordering. 15+17 = 32 HTTP tests with real Cloudinary.

## ✅ Rate limiting — IMPLEMENTED (Phase 5.1.1, Upstash Redis)

Distributed rate limiting via @upstash/ratelimit + @upstash/redis (REST API).
Wired into all 8 Student API operations: 3 mutations (fail-closed, 10/min) +
5 reads (fail-open, 60/min). Keyed by (profileId, endpoint). Verified with real
Upstash Redis backend: 10 allowed, 5 denied (429), Retry-After present, no
sensitive info leaked, independent per-user/per-endpoint limits, no mutation
after rejection.

## 🟡 Rate limiting — interface only (Phase 5.1)

`src/lib/api/rate-limit.ts` provides an interface + in-memory dev limiter. Not yet applied per-endpoint. Production requires a distributed limiter (Upstash Redis configured but not wired).

## ✅ M3/M4/M5 — RESOLVED (Phase 4.2, migration 0018): storage policies tightened

Upload policies use `owner IS NULL OR owner=auth.uid()`; room-photos has no
ownership check; verification-evidence upload is open to any authenticated
user; no property-level ownership validation. **Resolved:** migration 0018 dropped 7 weak policies, created 12 tightened ones (owner=auth.uid() required; property-manager validation for marketplace photos; applicant/officer restriction for verification-evidence). Remaining: object-path property binding (server-side, deferred to storage-using feature phase).

---

## 🟠 R1 — Public website data layer still broken until Milestone 1C

The new `properties`/`units` tables exist (Phase 3) and RLS now allows anonymous
SELECT on published properties (Phase 4), but `src/lib/supabase/property-server.ts`
still queries the old dropped table names, and there are no published properties
seeded. **Until Milestone 1C rewrites `property-server.ts` and seeds published
properties, the public property/university/search pages will still error or
return empty.** Static pages remain functional.

**Mitigation:** Milestone 1C rewrites the data layer against the new schema.

## 🟠 R2 — Stale TypeScript types (`database.types.ts`)

`src/lib/supabase/database.types.ts` still describes the dropped legacy schema.
The new schema is now in place; types must be regenerated before any service is
re-enabled against it.

**Mitigation:** Regenerate from the new schema in Phase 4/1B (via
`supabase gen types` or manual typed client).

## 🟠 R3 — Storage bucket policies reference dropped tables

The 10 retained storage policies still reference the old table structure. The
new `properties`/`units`/`profiles` tables exist, but storage policies have not
been re-aligned.

**Mitigation:** Storage policies re-created against the new ownership model in
Phase 5 (RLS & grants).

## 🟠 R4 — Dead code remains in the repo

`src/components/admin/*` and `src/lib/supabase/*-service.ts` reference the
retired schema; they will cause `tsc`/`eslint` to fail when those checks run.

**Mitigation:** Removed/replaced in the implementation phase that owns each
domain.

## 🟡 R5 — `netlodge_internal._migrations` orphaned

Preserved but unused; harmless. Active tracker is
`supabase_migrations.schema_migrations` (11 rows).

## 🟡 R6 — Auth users lack profile rows

The 36 preserved `auth.users` identities have no `profiles` rows yet. The
`profiles` table exists but is not auto-populated on auth signup (a trigger to
create a profile row on `auth.users` INSERT is deferred to Milestone 1A).
Existing users can be backfilled.

## 🟡 R7 — No RLS enabled yet

The Phase 3 schema is designed for RLS but **RLS is not yet enabled** on any
table, and no grants have been configured. Until Phase 5, the tables are
accessible only via the service-role key (server-side) or the postgres role.
This is expected — Phase 4/5 implements centralized authorization + RLS.

## 🟡 R8 — Facilities are free-text tags

`property_facilities` / `unit_facilities` use free-text `facility` values rather
than a fixed catalogue. Filtering UI may show inconsistent tags until a
reference catalogue is added (a future migration can introduce one without
breaking data).

## 🟡 R9 — Co-ownership share not sum-validated

`property_ownerships.ownership_share` allows any value 0–100 per row; no trigger
enforces that shares sum to 100 per property. Acceptable while co-ownership is
not exercised; add a trigger when needed.

---

## Risks NOT present (confirmed mitigated)

- **PROD modification** — impossible; physically unreachable, safety guard
  enforces TEST ref in DSN.
- **Unrecoverable reset** — backup is restore-validated.
- **Loss of Auth identities / storage / extensions** — all preserved.
- **Inconsistent migration tracking** — 11 migrations recorded, DB agrees.
- **Schema correctness** — 39 Phase 3 regression tests + 33 Phase 4 security tests pass.
- **RLS enforcement** — all 34 tables RLS-enabled, 99 policies, least-privilege grants; agent/landlord/suspended boundaries verified via simulated JWT identities.
- **Self-escalation** — blocked by RLS (user_roles/user_permissions admin-only writes).
