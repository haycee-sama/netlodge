# 16 — Student API Design (Phase 5.1)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Schema mapping (actual TEST DB)

| API concept | Table | Key columns |
|---|---|---|
| Student identity | `profiles` (1:1 with `auth.users`) | id, auth_user_id, email (citext), first_name, last_name, phone, avatar_url, account_status |
| Student profile | `student_profiles` (1:1 with profiles) | user_id, university_id (FK→universities, nullable), matric_number, department, faculty, level, verification_status |
| Favourites | `favourites` | id, user_id, property_id (required), unit_id (nullable), UNIQUE(user_id, property_id, unit_id) |
| Discovery | `properties` + `units` | properties.status='published'; units.rent_kobo (kobo), units.status |

**NULL unit_id uniqueness (fixed, migration 0020):** PostgreSQL treats NULL as
distinct in ordinary UNIQUE constraints. Migration 0020 added two partial unique
indexes: (user_id, property_id) WHERE unit_id IS NULL and
(user_id, property_id, unit_id) WHERE unit_id IS NOT NULL. Database-enforced —
survives concurrent requests. Concurrency test: 5 simultaneous POSTs -> exactly
one 201, four 409, one DB row (verified for both property-level and unit-level).

---

## 2. Database type generation

`src/lib/supabase/database.types.ts` regenerated from the TEST schema via
`supabase gen types --schema public --db-url`. 986 lines, all 34 tables + 18
enums. New routes use `createTypedClient()` (`src/lib/supabase/typed-server.ts`)
for schema-typed queries. The legacy `createClient()` (untyped) is retained for
backward compat with existing modules.

---

## 3. Endpoints implemented

| Method | Path | Authorization | Purpose |
|---|---|---|---|
| GET | `/api/v1/student/profile` | requireAccountActive | own profile + student profile |
| PATCH | `/api/v1/student/profile` | requireAccountActive | update allowlisted fields (first_name, last_name, phone, avatar_url, matric_number, department, faculty, level, university_id). Privileged fields (account_status, verification_status, user_id, roles, permissions) NEVER in allowlist. `.strict()` Zod rejects excess properties. |
| GET | `/api/v1/student/overview` | requireAccountActive | profile completeness, verification status, favourites count |
| GET | `/api/v1/student/favourites` | requireAccountActive | list own favourites (paginated) |
| POST | `/api/v1/student/favourites` | requireAccountActive | create favourite (validates property exists+published; unit belongs to property; pre-check duplicate for NULL unit_id) |
| DELETE | `/api/v1/student/favourites/[id]` | requireAccountActive | delete own favourite (404 if not found/not owned) |
| GET | `/api/v1/student/account` | requireAccountActive | safe account info + active roles |
| GET | `/api/v1/student/discover` | requireAccountActive | browse published properties with starting rent + available units count; filters: q, university, state, city, neighbourhood, property_type, min/max rent; sort: newest/price_asc/price_desc |

All endpoints use the Phase 5.0 shared architecture: `withErrorHandling`, typed
client, RLS-enforced row access, stable error codes, correlation IDs.

---

## 4. Authorization rules

- Identity derived from `requireAccountActive()` (Supabase session →
  `self_profile_id()`). Never trusts body-supplied user IDs.
- Favourites: RLS `favourites_self` policy enforces `user_id = self_profile_id()`
  for all operations. Another student's favourite id → 404 (concealed).
- Profile update: Zod `.strict()` allowlist; RLS `profiles_update_own` /
  `student_profiles_update_own` lock privileged fields (account_status,
  verification_status) via WITH CHECK.
- Discover: RLS `properties_select_published_anon/auth` returns only
  `status='published'` properties; private ownership/agent info excluded.
- Audit: profile updates log via `log_audit_event('user.profile_update')` — a
  user-level event the trusted function permits.

---

## 5. Rate limiting

**Status: NOT implemented per-endpoint.** enforceRateLimit() exists but is NOT
called in any Student API route. No student endpoint is rate-limited. Student
mutation endpoints (POST /favourites, PATCH /profile, DELETE /favourites/[id])
are NOT production-ready until rate limiting is wired (Upstash Redis, keyed by
profileId+endpoint).

---

## 6. HTTP integration test evidence

`scripts/tests/http-student-api.test.ts` + `run-http-tests.sh` — starts the
Next.js dev server, creates test users via the Supabase Auth admin API, signs in
via `@supabase/ssr` (in-memory cookie jar for exact encoding match), and
exercises all endpoints via real HTTP requests.

**Result: 17 passed / 0 failed.** Coverage:
- Unauthenticated → 401.
- Authenticated student → 200 (profile, overview, account, discover, favourites).
- Suspended student → 403.
- Multi-role user (student+landlord) → 200.
- Favourites: POST 201, duplicate 409, GET 200, DELETE own 204, DELETE
  non-existent 404.
- IDOR: studentA DELETE studentB's favourite → 404.
- Mass-assignment: PATCH account_status → validation_failed (400/422).
- Invalid UUID → 400/422; non-existent property → 404.

---

## 7. Test results (reconciled)

| # | Suite | Result |
|---|---|---|
| 1 | `schema_test.py` | 39 / 0 |
| 2 | `security_test.py` | 33 / 0 |
| 3 | `audit_probe.py` | 6 / 0 |
| 4 | `remediation_test.py` | 23 / 0 |
| 5 | `post_remediation_audit.py` | 36 / 0 |
| 6 | `api_authorization_test.py` | 13 / 0 |
| 7 | `http-student-api.test.ts` (new) | 17 / 0 |
| | **Total** | **167 / 0** |

39 + 33 + 6 + 23 + 36 + 13 + 17 = **167**. Typecheck (`tsc --noEmit`) clean.
Lint: pre-existing legacy frontend errors only (not in new API files).

---

## 8. Security review

- ✅ No IDOR — favourites DELETE scoped to `user_id = self`; another user's id → 404.
- ✅ No mass assignment — Zod `.strict()` allowlist; privileged fields rejected.
- ✅ No privilege escalation — account_status/verification_status locked by RLS WITH CHECK.
- ✅ No cross-user data leakage — RLS self-scoping on favourites/profiles.
- ✅ Audit integrity — profile updates via trusted `log_audit_event` (user-level only).
- ✅ No SQL injection — parameterized Supabase client queries.
- ✅ Validated FK references — property_id, unit_id checked before favourite insert.
- 🟡 Rate limiting — interface exists, not yet applied per-endpoint.

---

## 9. Known limitations / deferred

- No booking/payment endpoints (Phase 5.2+).
- Rate limiting interface only (not wired per-endpoint; production needs Redis).
- `database.types.ts` is generated but legacy services still use untyped client.
- Public website `property-server.ts` not yet migrated to new schema (Milestone 1C).
- No idempotency keys (no sensitive mutations beyond favourites; deferred).
