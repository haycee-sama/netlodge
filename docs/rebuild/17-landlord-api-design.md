# 17 — Landlord API Design (Phase 5.2)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Schema-to-endpoint mapping

| API concept | Table | Key columns |
|---|---|---|
| Landlord profile | `landlord_profiles` | user_id, company_name, verification_status, payouts_enabled |
| Property | `properties` | id, name, property_type, status, university_id, city_id, address, published_at |
| Ownership | `property_ownerships` | property_id, landlord_user_id, ownership_share, is_primary_owner |
| Unit | `units` | id, property_id, unit_type, status, capacity, rent_kobo, caution_fee_kobo |
| Facilities | `property_facilities` / `unit_facilities` | (property_id/unit_id, facility) — PK pairs |
| Images | `property_images` / `unit_images` | property_id/unit_id, storage_path, is_cover |

## 2. Endpoints implemented (10 handlers)

| Method | Path | Authorization |
|---|---|---|
| GET | `/api/v1/landlord/profile` | requireAccountActive |
| PATCH | `/api/v1/landlord/profile` | requireAccountActive + rate-limit (mutation) |
| GET | `/api/v1/landlord/overview` | requirePermission(landlord.properties.read_own) |
| GET | `/api/v1/landlord/properties` | requirePermission(landlord.properties.read_own) |
| POST | `/api/v1/landlord/properties` | requirePermission(landlord.properties.create) + service-role INSERT |
| GET | `/api/v1/landlord/properties/[propertyId]` | requirePropertyManagement(propertyId) |
| PATCH | `/api/v1/landlord/properties/[propertyId]` | requirePropertyManagement(propertyId) |
| GET | `/api/v1/landlord/properties/[propertyId]/units` | requirePropertyManagement(propertyId) |
| POST | `/api/v1/landlord/properties/[propertyId]/units` | requirePropertyManagement(propertyId) |
| GET/PATCH | `/api/v1/landlord/properties/[propertyId]/units/[unitId]` | requirePropertyManagement(propertyId) |
| GET | `/api/v1/landlord/verification-status` | requireAccountActive |

## 3. Authorization model

- Identity from session → `self_profile_id()`. Never trusts body-supplied IDs.
- Property CRUD: `requirePropertyManagement(propertyId)` → `can_manage_property(profileId, propertyId)` (owns OR has active assignment).
- Cross-landlord: `can_manage_property` returns false for another landlord's property → 404 (concealed).
- Unit CRUD: `requirePropertyManagement(propertyId)` checks the PARENT property ownership. Unit queries also filter by `property_id` (belt-and-braces).
- Mass-assignment: Zod `.strict()` allowlist on PATCH; `status` field excluded (properties can't be published directly; units `status` is in the allowlist for availability management).
- Rate limiting: all endpoints wired with `enforceRateLimit` (mutations fail-closed 10/min, reads fail-open 60/min).

## 4. Property creation flow

1. `requirePermission("landlord.properties.create")` — server-side authorization.
2. Service-role client INSERT property (status="draft" — NOT auto-published).
3. Service-role client INSERT ownership (landlord_user_id = profileId from session).
4. If ownership fails → cleanup (delete orphaned property).
5. Audit via `log_audit_event('property.created')`.
6. Return 201 with property data.

Service-role is used for the INSERT because the RLS `has_permission(auth.uid())` policies have a known PostgREST resolution issue (documented in `10-remaining-risks.md`). Authorization is done BEFORE the service-role operation.

## 5. Migrations applied

- **0021** — Fix `has_permission`/`is_account_active` to resolve `auth.uid()` as either profiles.id or auth.users.id. Fixes 77 RLS policies that called `has_permission(auth.uid(), ...)`.
- **0022** — Block direct authenticated INSERT on `property_ownerships` (security fix: closes a privilege escalation where a landlord could claim ownership of any property).

## 6. HTTP integration test results (20/0)

Real HTTP tests with Next.js dev server + Supabase auth + @supabase/ssr cookies:
- Auth: unauthenticated 401, non-landlord 403, landlord 200, suspended 403.
- Property CRUD: POST 201 (status=draft), GET own 200, GET other's 404, PATCH own 200, PATCH other's 404, mass-assign status rejected.
- Unit CRUD: POST 201, GET 200, GET detail 200, PATCH 200, cross-property POST 404, invalid capacity/type rejected.
- Ownership integrity: ownership created for landlord A, not for landlord B's property.
- Test isolation: 20/0 on two consecutive runs.

## 7. Known limitations

- RLS `has_permission(auth.uid())` policies have a PostgREST resolution issue — property creation uses the service-role client (after authorization) as a workaround. A future migration should change the policies to use `self_profile_id()` instead of `auth.uid()`.
- Facilities and images endpoints not implemented in this milestone (deferred to a future phase).
- `database.types.ts` regenerated; typed client used for user-scoped queries; service-role client typed for trusted operations.
