# 18 — Landlord Security Closure & Cloudinary Image Management (Phase 5.2.1 + 5.2.2)

**Date:** 2026-11-10 (UTC)
**TEST project:** `mmepornkpjfuvsmbzrlg`. **PROD untouched.**

---

## 1. Migration 0023 audit — RLS identity correction

**Discrepancy reconciliation:** The "77" count was the number of `has_permission(auth.uid()`
string occurrences in migration SQL files (some policies had the pattern in both
USING and WITH CHECK). The "46" count was the actual number of distinct affected
RLS policies in the live database. **Both counts are correct** — they measure
different things.

**Live DB verification:** 0 remaining policies use `has_permission(auth.uid())`.
All 46 affected policies now use `has_permission(public.self_profile_id())`.

## 2. Migration 0024 audit — transactional RPC

- SECURITY DEFINER, owner=postgres, fixed `search_path = public, auth` ✅
- EXECUTE: authenticated + service_role only; anon/PUBLIC revoked ✅
- Derives landlord from `self_profile_id()` (not client-supplied) ✅
- Verifies `has_permission(profile_id, 'landlord.properties.create')` ✅
- Atomic property + ownership creation (single PL/pgSQL transaction) ✅
- Property status forced to 'draft' (never auto-published) ✅
- Audit event recorded via direct INSERT ✅

## 3. Cloudinary image management

### Architecture
- **Cloudinary**: public property/unit listing images (signed upload, CDN delivery)
- **Supabase PostgreSQL**: image metadata, ownership, ordering, cover designation
- **Supabase Storage**: private verification documents (unchanged, separate)

### Upload lifecycle (two-step)
1. **POST /images** — server validates ownership + file type/size, generates
   server-controlled Cloudinary folder/public_id, returns signed upload params.
2. **Client uploads directly to Cloudinary** using the signed params.
3. **POST /images/register** — server verifies the asset via Cloudinary Admin API,
   validates public_id matches the property, inserts metadata.
4. **DELETE /images/[id]** — deletes DB metadata + Cloudinary asset (best-effort).

### Migration 0025 — Cloudinary columns
Added to `property_images` and `unit_images`:
- `cloudinary_public_id text`, `cloudinary_asset_id text`, `format text`,
  `width integer`, `height integer`, `bytes bigint`, `uploaded_by uuid`
- `storage_path` made nullable (backward compat with existing Supabase images)
- CHECK constraint: at least one storage identifier must be set

### Migration 0026 — Restore DELETE grant
Migration 0017 had revoked DELETE on `property_images`/`unit_images` from
authenticated. Restored — the RLS `property_images_manage` policy enforces
`can_manage_property(self_profile_id(), property_id)`, so only authorized
landlords/agents can delete.

### File validation
- Allowed: JPEG, PNG, WebP (server-side Zod + Cloudinary `allowed_formats`)
- Rejected: SVG, oversized (>8MB), invalid MIME types
- Server-controlled paths: `netlodge/properties/{propertyId}/{uuid}`

### Endpoints implemented (property images)
- `GET /api/v1/landlord/properties/[id]/images` — list
- `POST /api/v1/landlord/properties/[id]/images` — upload authorization
- `POST /api/v1/landlord/properties/[id]/images/register` — verify + register
- `PATCH /api/v1/landlord/properties/[id]/images/[imageId]` — update cover/order
- `DELETE /api/v1/landlord/properties/[id]/images/[imageId]` — delete metadata + asset

### Security evidence (17/17 HTTP tests with real Cloudinary)
- Upload auth: signed params with server-controlled public_id ✅
- Cross-landlord: landlord B denied (404) for landlord A's property ✅
- SVG rejected, oversized rejected ✅
- Path mismatch rejected (public_id doesn't match property) ✅
- Real Cloudinary upload + Admin API verification ✅
- Cover image management (set/unset) ✅
- Deletion: DB metadata + Cloudinary asset ✅
- Unauthenticated denied (401) ✅

## 4. Test results (218 passed / 0 failed)

| Suite | Result |
|---|---|
| schema_test | 39 / 0 |
| security_test | 33 / 0 |
| audit_probe | 7 / 0 |
| remediation_test | 23 / 0 |
| post_remediation_audit | 36 / 0 |
| api_authorization_test | 13 / 0 |
| http-student-api | 17 / 0 |
| favourites-concurrency | 6 / 0 |
| rate-limit | 7 / 0 |
| http-landlord-api | 20 / 0 |
| http-landlord-images (new) | 17 / 0 |
| **Total** | **218 / 0** |

29 migrations tracked. Typecheck: pre-existing `ArrayBufferLike` error in legacy
`uploadToCloudinary` (not in new code).

## 5. Remaining risks
- 🟡 Unit image endpoints deferred (same pattern as property images).
- 🟡 Pre-existing typecheck error in legacy `cloudinary/server.ts` `uploadToCloudinary`.
- 🟡 Public website `property-server.ts` not migrated (Milestone 1C).
- ✅ RLS identity fix verified (0 remaining `has_permission(auth.uid())` policies).
- ✅ Service-role workaround eliminated (transactional RPC).
- ✅ Cloudinary integration verified with real uploads + Admin API.
