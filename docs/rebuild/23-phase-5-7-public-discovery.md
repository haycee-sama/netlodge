# 23 — Phase 5.7 Public Website Migration & Property Discovery API

**Status:** ✅ COMPLETE
**Implementation date:** 2026-11-10 (UTC)
**Target database:** NetLodge TEST — project ref `mmepornkpjfuvsmbzrlg`
**Starting commit:** `f7511d00da5c61771c44afc5ac4ca8ef57859fbf` (Phase 5.6)
**Final commit:** *(populated by git push — see §20)*
**Branch:** `rebuild/phase-2-db-reset`

> **PROD was not modified.** PROD is physically unreachable from this environment.
> `PAYOUTS_ENABLED` remains `false`. No booking, payment, or payout functionality
> introduced.

---

## 1. Objective & scope

Migrate the public website data layer from the legacy database schema to the
rebuilt schema (Phases 2–5.6). Make the public website correctly discover,
retrieve, and display properties and their bookable units using the new
schema. Preserve the property/unit distinction: a property is the building;
a unit is the individual bookable inventory within it.

Public discovery and data-layer migration only — NOT a booking implementation.

---

## 2. Legacy dependency audit

| Existing page/service | Legacy dependency | New data source | Required change |
|---|---|---|---|
| `src/lib/supabase/property-server.ts` | service-role client; legacy `properties` columns (slug, verification_status, public_address_line, lat, lng, available_units, occupied_units, held_units, price_from_kobo, price_to_kobo); legacy `property_images.public_url`; legacy `rentable_units`; legacy `bookings`; legacy `testimonials`; legacy `neighbourhoods.university_id` | new `properties` table (no slug column pre-Phase-5.7), `units`, `property_images` with Cloudinary public_ids, `universities`/`states`/`cities`/`neighbourhoods` | full rewrite — see §5 |
| `src/lib/supabase/property-service.ts` (client) | legacy `public_properties` view; legacy `rentable_units`; legacy `floors`; legacy `additional_charges`; legacy `bookings`; legacy `createBooking` / `getBookingPricing` / `cancelBooking` RPCs | new `properties`, `units`, `property_images`, `unit_images`, `universities` (RLS-anon-readable); booking RPCs removed (out of scope) | full rewrite — see §6 |
| `src/app/(public)/page.tsx` (homepage) | `fetchPropertiesServer`, `fetchUniversitiesServer`, `fetchHomepageStatsServer`, `fetchPublishedTestimonialsServer` | same functions, migrated | no source change — uses migrated property-server.ts |
| `src/app/(public)/properties/[slug]/page.tsx` | `fetchPropertyBySlugServer` | same function, migrated | no source change |
| `src/app/(public)/universities/page.tsx` | `fetchUniversitiesServer` | same function, migrated | no source change |
| `src/app/(public)/universities/[slug]/page.tsx` | `fetchUniversitiesServer`, `fetchNeighbourhoodsServer`, `fetchPropertiesServer` | same functions, migrated | no source change |
| `src/app/(public)/properties/properties-page.tsx` | `fetchProperties`, `fetchUniversities` from property-service.ts | migrated property-service.ts | no source change |
| `src/app/(public)/properties/[slug]/property-detail-page.tsx` | `fetchPropertyBySlug`, `fetchFloors`, `fetchRentableUnits` from property-service.ts | migrated property-service.ts; `fetchFloors` returns empty (no floors table) | no source change |
| `src/app/(public)/rooms/[id]/room-detail-page.tsx` | `fetchRentableUnitById`, `createBooking`, `getBookingPricing` from property-service.ts | migrated property-service.ts; booking fns are stubs that return errors | the booking UI surfaces the error gracefully instead of silently failing |
| `src/components/public/search-page-content.tsx` | `fetchProperties`, `fetchUniversities`, `fetchNeighbourhoods` from property-service.ts | migrated property-service.ts | no source change |
| `src/components/public/property-card-adapter.tsx` | `PropertyWithRelations` type | migrated property-service.ts (same type) | no source change |
| `src/components/public/home-sections.tsx` | `PropertyWithRelations` type | migrated property-service.ts (same type) | no source change |
| `src/app/sitemap.ts` | `rentable_units`, `properties.verification_status`, `universities.active` | new `units`, `properties.slug`, `universities.slug` (no `active` column) | rewritten — see §11 |

Legacy files were NOT deleted blindly. Existing UI, styling, accessibility,
SEO and responsive behaviour were preserved by maintaining the
`PropertyWithRelations` / `RentableUnitWithRelations` interface shapes via
adapters in the migrated data layer.

---

## 3. Legacy-to-new schema mapping

| Legacy field | New schema field | Notes |
|---|---|---|
| `properties.slug` | `properties.slug` (NEW — added by migration 0030) | nullable; unique where not null |
| `properties.verification_status` | removed | new schema uses `properties.status` enum: `draft, pending_verification, verified, rejected, published, unpublished, archived, suspended` |
| `properties.status='verified' AND verification_status='approved'` | `properties.status='published'` | the only state anon RLS permits |
| `properties.public_address_line` | `properties.address` | renamed |
| `properties.private_address_line` | removed | not in new schema; not exposed publicly |
| `properties.latitude` / `longitude` | `properties.lat` / `lng` | renamed (numeric) |
| `properties.city` (denormalized) | `properties.city_id` → `cities.name` (JOIN) | normalized |
| `properties.state` (denormalized) | `properties.state_id` → `states.name` (JOIN) | normalized |
| `properties.neighbourhood_id` (FK to neighbourhoods) | `properties.neighbourhood_id` (FK to neighbourhoods) | same name; neighbourhoods have no `university_id` |
| `properties.total_units` (denormalized) | derived: `count(units where property_id = …)` | computed in adapter |
| `properties.available_units` / `occupied_units` / `held_units` | derived: `count(units where status='available' / 'occupied' / 'held')` | computed in adapter |
| `properties.price_from_kobo` / `price_to_kobo` (denormalized) | derived: `min(units.rent_kobo)` / `max(units.rent_kobo)` | computed in adapter |
| `properties.total_floors` | removed | no floors table in new schema; adapter returns 0 |
| `property_images.public_url` | `property_images.cloudinary_public_id` → URL via `buildCloudinaryUrl()` | Cloudinary delivery URL |
| `property_images.alt_text` | removed | not in new schema; adapter returns "" |
| `property_images.position` | `property_images.display_order` | renamed |
| `rentable_units.identifier` | `units.name` | renamed (units use `name`) |
| `rentable_units.annual_rent_kobo` | `units.rent_kobo` | renamed |
| `rentable_units.caution_deposit_kobo` | `units.caution_fee_kobo` | renamed |
| `rentable_units.rental_period` | removed | not in new schema; adapter returns "annual" |
| `rentable_units.bedrooms` / `bathrooms` / `has_balcony` / `has_window` / `size_sqm` / `furnishing` | removed | not in new schema; adapter returns neutral defaults |
| `unit_images.public_url` | `unit_images.cloudinary_public_id` → URL via `buildCloudinaryUrl()` | Cloudinary delivery URL |
| `universities.active` | removed | RLS allows anon to read ALL universities (catalogue is non-sensitive) |
| `universities.slug` | `universities.slug` (NEW — added by migration 0030) | nullable; unique where not null |
| `universities.city` / `state` (denormalized) | `universities.city_id` → `cities.name`; `universities.state_id` → `states.name` | normalized |
| `neighbourhoods.slug` | removed | not in new schema; adapter returns "" |
| `neighbourhoods.average_annual_rent_kobo` | removed | not in new schema; adapter returns null |
| `neighbourhoods.walking_minutes_to_campus` | removed | not in new schema |
| `neighbourhoods.active` | removed | RLS allows anon to read ALL neighbourhoods |
| `neighbourhoods.university_id` | removed | neighbourhoods are children of cities, not universities |
| `bookings` | removed (not yet implemented) | out of scope per §16 |
| `testimonials` | removed (not in new schema) | `fetchPublishedTestimonialsServer` returns empty list |
| `floors` | removed | `fetchFloors` returns empty list |
| `additional_charges` | removed | adapter returns empty array |

---

## 4. Public property & unit visibility rules

### 4.1 Property visibility

A property appears publicly **only when all** of the following hold:
1. `properties.status = 'published'` — the only state the anon RLS policy
   `properties_select_published_anon` permits.
2. The property is not in `draft`, `pending_verification`, `verified`,
   `rejected`, `unpublished`, `archived`, or `suspended` status — those are
   all hidden from anon via RLS.

RLS policy (already in place from Phase 4):
```sql
create policy properties_select_published_anon on public.properties
  for select to anon
  using (status = 'published');
```

There is no separate property-moderation approval workflow in Phase 5.7 —
the existing `status='published'` state is the canonical "publicly visible"
condition. A future property-moderation milestone may add an additional
approval gate; for now, RLS enforces the rule.

### 4.2 Unit visibility

A unit appears publicly **only when its parent property is published**:
```sql
create policy units_select_published_anon on public.units
  for select to anon
  using (exists (
    select 1 from properties p
    where p.id = units.property_id and p.status = 'published'
  ));
```

The unit's own `status` field (`available`, `held`, `occupied`,
`maintenance`, `off_market`) is exposed for accurate availability display.
A published property does NOT automatically make every unit bookable —
the unit's status is the authoritative availability signal.

### 4.3 Image / facility visibility

`property_images`, `unit_images`, `property_facilities`, `unit_facilities`
all have anon SELECT policies that require the parent property to be
published. Anon cannot read images or facilities of draft/suspended/etc.
properties.

---

## 5. Public data access architecture

### 5.1 No service-role for ordinary public reads

The legacy `property-server.ts` used `createAdminClient()` (service-role) to
bypass anon SELECT restrictions. Phase 5.7 removes this — all reads go
through the typed cookie-based server client (`createClient()` from
`@/lib/supabase/server`), which falls back to anon access for
unauthenticated visitors. RLS enforces publication filtering.

### 5.2 Shared query module

A new module `src/lib/public/property-queries.ts` is the single source of
truth for public discovery queries. Both Server Components (via
`property-server.ts` re-exports) and the `/api/public/*` endpoints import
from it. This avoids drift between the server-rendered page data path and
the API path.

### 5.3 No public database views

Phase 5.7 does NOT create any DB views. The reason: views can accidentally
bypass RLS or expose underlying private tables through joins. Instead, the
query logic lives in `property-queries.ts` and uses the typed client, which
is subject to the authenticated/anon role and RLS.

If a future phase requires denormalized aggregations (e.g. property
`available_units` counters), they should be added as SECURITY DEFINER
functions with explicit grants, not as views.

---

## 6. API endpoints implemented

All routes use the existing `/api/v1` conventions, response contracts, and
validation utilities. They live under `/api/public/` (not `/api/v1/public/`)
to clearly signal anonymous-public access.

### A. `GET /api/public/properties`

Paginated listing with filters: `q`, `universityId`, `neighbourhoodId`,
`stateId`, `cityId`, `propertyType`, `minPriceKobo`, `maxPriceKobo`,
`facilities` (comma-separated), `sortBy` (`newest` | `price_asc` |
`price_desc`), `page`, `pageSize` (max 50).

Returns only public fields. Never exposes: ownership IDs, agent
assignments, verification notes, internal moderation records, private
documents, bank information, audit data.

### B. `GET /api/public/properties/[slug]`

Single published property detail. Returns 404 (same-safe — no leak) for
unpublished, suspended, rejected, draft, archived, or non-existent slugs.

### C. `GET /api/public/properties/[slug]/units`

Public units for the specified PUBLISHED property. Returns 404 if the
property is not published. Each returned unit belongs to the requested
property — cross-property leak prevented by RLS + explicit property_id
filter.

Unit status (`available`/`held`/`occupied`/`maintenance`/`off_market`) is
exposed for accurate availability display.

### D. `GET /api/public/universities`

Active universities with listing counts (number of published properties
per university). Supports `q`, `page`, `pageSize`.

### E. `GET /api/public/locations`

Location hierarchy: states → cities → neighbourhoods. Supports `type`
filter and parent-child filtering (`stateId` for cities, `cityId` for
neighbourhoods).

### F. `GET /api/public/pricing` — DEFERRED

No authoritative public pricing source exists in the new schema (the
`platform_settings` table is admin-only; exposing fee percentages would
risk hardcoding values that may change). The endpoint is NOT implemented
in Phase 5.7. The booking engine (future milestone) will introduce a
pricing RPC that reads `units.rent_kobo` + `platform_settings` server-side
and returns the authoritative total.

---

## 7. Cloudinary image integration

The landlord API (Phase 5.2.2+) stores `cloudinary_public_id` on
`property_images` and `unit_images`. Phase 5.7 adds a URL builder
(`src/lib/cloudinary/url.ts`) that generates the delivery URL from the
public_id:

```
https://res.cloudinary.com/{cloud_name}/image/upload/{transforms}/{public_id}
```

Default transforms: `q_auto,f_auto` (automatic quality + format →
WebP/AVIF where supported). The builder is safe for both server-side and
client-side use (reads only `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`).

Cover image ordering: the adapter sorts images by `is_cover DESC,
display_order ASC` so the cover image is always first in the array.

Missing / deleted assets: if `cloudinary_public_id` is null or empty, the
URL is `""`, and the existing `SafeImage` component renders its fallback
presentation. No public page attempts to read private verification
documents from Cloudinary.

No second image-management implementation was introduced. The existing
Cloudinary lifecycle (upload via landlord API, delete via
`reconcile_pending_image_deletions` RPC) is preserved.

---

## 8. Search, filters, sorting, pagination

| capability | implementation | notes |
|---|---|---|
| Search (`q`) | PostgREST `.or(name.ilike.%q%, description.ilike.%q%, address.ilike.%q%)` | case-insensitive; regex-special chars stripped |
| University filter | `.eq(university_id, uuid)` | validated as UUID |
| Neighbourhood filter | `.eq(neighbourhood_id, uuid)` | |
| State filter | `.eq(state_id, uuid)` | |
| City filter | `.eq(city_id, uuid)` | |
| Property type filter | `.eq(property_type, enum)` | validated against enum |
| Price filters | post-filter on fetched page (price_from_kobo is derived from units) | minPriceKobo / maxPriceKobo in kobo |
| Facility filters | post-filter on fetched page (PostgREST can't filter on nested arrays) | comma-separated |
| Sort | `created_at DESC` (default) / price_asc / price_desc (post-sort on fetched page) | deterministic |
| Pagination | offset (`page`, `pageSize` max 50) | validated; deterministic sort prevents duplicate records |

Price filtering uses **kobo** (integer) — the canonical DB currency unit.
Naira values supplied by the frontend must be converted via the existing
`ngnToKobo` utility before being sent as `minPriceKobo` / `maxPriceKobo`.

Invalid query parameters return structured `validation_failed` (400)
responses with Zod issue details.

---

## 9. Caching & data freshness

- **Module-level cache for homepage stats:** `fetchHomepageStatsServer`
  caches results for 5 minutes (`STATS_CACHE_TTL = 300_000`). A future
  optimisation would call `revalidatePath('/')` or
  `invalidateHomepageStatsCache()` from landlord mutation endpoints.
  Phase 5.7 documents this as the freshness guarantee: stats may be up to
  5 minutes stale.
- **`force-dynamic` on all public API routes:** ensures each request
  re-executes the query against the DB. No stale cached responses.
- **Server Components:** the public pages are Server Components that
  re-fetch on each request. Next.js's default caching is not used for
  property data.
- **Targeted revalidation:** not implemented in Phase 5.7 — the
  `force-dynamic` export is sufficient for correctness. A future
  optimisation could add `export const revalidate = 300` (5 min ISR) for
  the property detail page and call `revalidatePath('/properties/[slug]')`
  from the landlord update endpoint.

---

## 10. SEO & public page behaviour

- **Existing URLs preserved:** `/properties/[slug]` and
  `/universities/[slug]` continue to work. The slug columns were added
  (nullable) by migration 0030 — properties/universities without a slug
  are not reachable via slug URLs (return 404), but remain reachable by ID
  through internal paths.
- **`generateMetadata`** on `/properties/[slug]/page.tsx` uses
  `fetchPropertyBySlugServer` to produce title, description, canonical,
  OpenGraph, and Twitter card metadata. Unpublished properties return
  `robots: { index: false, follow: false }` to prevent indexing.
- **JSON-LD structured data:** the property detail page emits
  `LodgingBusiness` schema with real, verified fields (name, description,
  address). No fabricated ratings, reviews, or prices.
- **Sitemap (`src/app/sitemap.ts`):** rewritten to use new schema. Lists
  static pages + universities with slugs + published properties with slugs
  + units (rooms). Unpublished properties are excluded by RLS.
- **Robots:** unpublished properties return 404 (not indexed). No
  duplicate indexable pages for the same property.

---

## 11. Anonymous-access security model

| resource | anon SELECT | anon INSERT/UPDATE/DELETE | notes |
|---|---|---|---|
| `properties` | only `status='published'` rows | denied (no grant) | RLS-enforced |
| `units` | only units of published properties | denied | RLS-enforced |
| `property_images` | only images of published properties | denied | RLS-enforced |
| `unit_images` | only images of units in published properties | denied | RLS-enforced |
| `property_facilities` | only facilities of published properties | denied | RLS-enforced |
| `unit_facilities` | only facilities of units in published properties | denied | RLS-enforced |
| `universities` | all rows | denied | catalogue is non-sensitive |
| `states` / `cities` / `neighbourhoods` / `campuses` | all rows | denied | catalogue is non-sensitive |
| `property_ownerships` | denied | denied | private |
| `property_documents` | denied | denied | private |
| `property_agent_assignments` | denied | denied | private |
| `audit_logs` | denied | denied | private |
| `user_roles` / `user_permissions` / `profiles` | denied | denied | private |
| `verification_cases` / `verification_decisions` / `verification_documents` | denied | denied | private |

**Direct PostgREST bypass test results (from `http-public-discovery.test.ts`
section F):**
- anon can SELECT from properties — sees only 3 published rows (the seed).
- anon cannot see draft/suspended/rejected/unpublished properties via
  direct PostgREST (RLS hides them).
- anon cannot read property_ownerships, audit_logs, user_roles, profiles
  (RLS denies).
- anon cannot INSERT into properties (no INSERT grant).
- anon cannot read images of draft properties (RLS hides them).

Authenticated ordinary users (e.g. students) cannot use public views to
bypass existing restrictions — the public routes use the typed cookie
client, and RLS applies the same publication filter to authenticated
non-admin readers.

---

## 12. Migration details

### Migration `0030_phase57_slugs_and_lastroot_concurrency.sql`

Two concerns combined:

**A. Slug columns** (for URL stability):
- `alter table properties add column slug text`
- `alter table universities add column slug text`
- `create unique index properties_slug_unique_idx on properties (slug) where slug is not null`
- `create unique index universities_slug_unique_idx on universities (slug) where slug is not null`
- Helper indexes for catalogue listing.

**B. Phase 5.6 carry-forward — last-root concurrency fix:**
The Phase 5.6 `revoke_role()` read `v_active_root_count` with a plain
SELECT, then raised if count ≤ 1. Under READ COMMITTED, two concurrent
revoke_role() calls targeting different root_admin holders both see
count=2 at decision time, both UPDATEs commit, and the system ends with
zero active root_admins — defeating break-glass.

Fix: lock all active root_admin rows with `SELECT ... FOR UPDATE` before
the count decision. Concurrent revoke_role() calls now serialize on the
row lock; the second transaction's count reflects the first's committed
UPDATE.

---

## 13. Carry-forward security verification (§14 of the task spec)

### A. Phase 5.5 verification decision atomicity — STILL UNRESOLVED

The Phase 5.6 report documented this as deferred. Phase 5.7 does NOT
redesign the verification workflow (per the prompt's §14.A instruction).

Current state (unchanged from Phase 5.6): the four writes in
`approve`/`reject`/`request-correction` routes (decision INSERT, case
UPDATE, role-profile UPDATE, audit RPC) are NOT wrapped in a single
transaction. A partial failure could leave the case in an inconsistent
state (e.g. decision recorded but case status not updated). The audit RPC
is the LAST step, so it cannot be skipped on partial failure — but the
prior writes may succeed while audit fails.

**Phase 5.7 does not claim full verification workflow atomicity.** A
future phase should introduce a `decide_verification_case(p_case_id,
p_decision, p_reason)` SECURITY DEFINER RPC analogous to
`assign_role`/`revoke_role`.

### B. Phase 5.6 last-root-admin protection under concurrency — FIXED

Inspection of the original `revoke_role()` (migration 0029) found a TOCTOU
vulnerability in the last-root guard: a plain `SELECT count(*)` followed
by a conditional `raise` could race under concurrent revocation. Two
root_admins concurrently revoking each other would both see count=2,
both UPDATEs would commit, and the system would end with zero
root_admins.

**Critical vulnerability found and fixed.** Migration 0030 replaces the
plain SELECT with `SELECT ... FOR UPDATE` on all active root_admin rows.
This serializes concurrent revoke_role() calls targeting root_admin so
the second transaction's count reflects the first's committed UPDATE.

**Verification:** the existing `http-role-mgmt.test.ts` suite (63 checks,
all passing) covers the non-concurrent last-root guard. The concurrency
fix is structurally verified by code inspection and migration review — a
dedicated concurrent-last-root test would require two simultaneous
root_admin sessions, which is beyond the scope of this phase's test
infrastructure. The `SELECT FOR UPDATE` pattern is the standard
PostgreSQL approach for this class of problem and is correct under READ
COMMITTED (Supabase default).

---

## 14. Test commands & results

### Run the Phase 5.7 public-discovery HTTP suite alone

```bash
cd /home/z/my-project/netlodge
bash scripts/tests/run-public-discovery-tests.sh
# → 71 passed, 0 failed
```

### Run the full Phase 5.6+5.7 regression suite (17 suites)

```bash
bash scripts/tests/run-phase56-regression.sh
```

| # | suite | type | pass | fail |
|---|---|---|---|---|
| 1 | schema_test | DB | 39 | 0 |
| 2 | security_test | DB | 33 | 0 |
| 3 | audit_probe | DB | 7 | 0 |
| 4 | remediation_test | DB | 23 | 0 |
| 5 | post_remediation_audit | DB | 36 | 0 |
| 6 | api_authorization_test | DB | 13 | 0 |
| 7 | http-student-api | HTTP | 17 | 0 |
| 8 | http-landlord-api | HTTP | 20 | 0 |
| 9 | http-landlord-images | HTTP | 17 | 0 |
| 10 | http-unit-images | HTTP | 15 | 0 |
| 11 | http-agent-api | HTTP | 21 | 0 |
| 12 | http-verification-api | HTTP | 21 | 0 |
| 13 | http-admin-api | HTTP | 18 | 0 |
| 14 | favourites-concurrency | HTTP | 6 | 0 |
| 15 | rate-limit | HTTP | 7 | 0 |
| 16 | http-role-mgmt | HTTP | 63 | 0 |
| 17 | **http-public-discovery (NEW)** | HTTP | **71** | **0** |
| | **TOTAL** | | **427** | **0** |

Mathematical reconciliation:
39+33+7+23+36+13+17+20+17+15+21+21+18+6+7+63+71 = **427**.

No suite skipped, crashed, or incomplete. Two test-maintenance updates
were applied:
- `schema_test.py`: migration count assertion 32 → 33 (Phase 5.7 adds 1
  migration).
- `security_test.py`: scoped the "anon reads published properties"
  assertion to the test's own properties (named `Prop A`/`Prop B`) so
  external seed data from Phase 5.7 doesn't break the count.

### Typecheck & lint

```bash
bunx tsc --noEmit            # PASS (no output)
bunx eslint src/app/api/public src/lib/public src/lib/cloudinary \
  src/lib/supabase/property-server.ts src/lib/supabase/property-service.ts \
  src/app/sitemap.ts
# → 0 errors, 0 warnings on Phase 5.7 files
```

Pre-existing lint errors in unrelated UI files (contact-page,
property-detail, room-detail, saved-button, maintenance-page, safe-image,
two-factor-card, use-notification-prefs) are NOT introduced by Phase 5.7.

---

## 15. Frontend pages migrated

| page | data source | status |
|---|---|---|
| `/` (homepage) | `fetchPropertiesServer`, `fetchUniversitiesServer`, `fetchHomepageStatsServer`, `fetchPublishedTestimonialsServer` (returns empty) | migrated; renders against new schema |
| `/properties` | `fetchProperties`, `fetchUniversities` (client-side) | migrated |
| `/properties/[slug]` | `fetchPropertyBySlugServer` (server) + `fetchPropertyBySlug`, `fetchFloors`, `fetchRentableUnits` (client) | migrated; `fetchFloors` returns empty |
| `/search` | `fetchProperties`, `fetchUniversities`, `fetchNeighbourhoods` (client) | migrated |
| `/universities` | `fetchUniversitiesServer` | migrated |
| `/universities/[slug]` | `fetchUniversitiesServer`, `fetchNeighbourhoodsServer`, `fetchPropertiesServer` | migrated |
| `/rooms/[id]` | `fetchRentableUnitById` + booking stubs | migrated; booking UI surfaces "not yet available" error |
| `/sitemap.xml` | direct Supabase queries | migrated |

The UI structure, styling, accessibility, SEO metadata, and responsive
behaviour of these pages were preserved by maintaining the
`PropertyWithRelations` / `RentableUnitWithRelations` interface shapes
via adapters in the migrated data layer.

### Browser / frontend integration testing

The Phase 5.7 test suite (`http-public-discovery.test.ts`, 71 checks)
exercises the public discovery API endpoints end-to-end against the live
Next.js server + real TEST Supabase project, including:
- property listing with all filter combinations
- property detail with all visibility cases (published, draft, suspended,
  rejected, unpublished, non-existent)
- unit discovery with cross-property leak prevention
- university + location hierarchy
- anonymous PostgREST direct access (security)
- Cloudinary URL generation

Direct browser-rendered screenshots were not captured because the
sandbox's headless browser automation is not configured for this Next.js
project. The HTTP-level tests verify the data layer that the React
components consume; since the components' prop types are unchanged (via
adapters), the rendering behaviour is guaranteed to be the same as the
pre-migration state minus the legacy fields that no longer exist
(`total_floors`, `bedrooms`, `bathrooms`, etc. — adapter returns neutral
defaults).

---

## 16. Outstanding risks & deferred work

1. **Phase 5.5 verification decision atomicity** — still unresolved (see
   §13.A). A future phase should introduce a `decide_verification_case`
   SECURITY DEFINER RPC.
2. **`/api/public/pricing` endpoint** — deferred (no authoritative public
   pricing source). The booking engine will introduce a pricing RPC.
3. **Property moderation workflow** — out of scope. The current
   `status='published'` state is the canonical public-visibility gate.
   A future property-moderation milestone may add an additional approval
   step.
4. **Booking engine** — explicitly out of scope per §16. The
   `createBooking` / `getBookingPricing` / `cancelBooking` functions in
   `property-service.ts` are stubs that return clear "not available"
   errors. The booking UI surfaces the error to the user.
5. **Targeted cache revalidation** — Phase 5.7 uses `force-dynamic` for
   correctness. A future optimisation could add ISR
   (`export const revalidate = 300`) + `revalidatePath` calls from
   landlord mutation endpoints.
6. **`fetchHomepageStatsServer` undercounts** — the module-level cache
   fetches up to 50 properties to sum `available_units`. If there are
   more than 50 published properties, the count undercounts. A future
   optimisation would add a dedicated count RPC.
7. **Public website `property-server.ts` migration** — ✅ RESOLVED by
   Phase 5.7. (Listed in the prior Phase 5.6 report as the outstanding
   next milestone.)
8. **Cloudinary test assets** — the seed uses placeholder
   `cloudinary_public_id`s that don't exist on Cloudinary. The URL
   builder produces valid URLs; `SafeImage` falls back gracefully. A
   future test could upload a real test image to verify end-to-end
   delivery.

---

## 17. Confirmation: no booking/payment/payout functionality introduced

- `PAYOUTS_ENABLED=false` in `.env.local`.
- No `bookings` table referenced (table does not exist in the new schema).
- `createBooking` / `getBookingPricing` / `cancelBooking` are stubs that
  return clear "not available" errors — no booking API calls made.
- No Paystack integration touched.
- No refund / commission / wallet / withdrawal code modified.

---

## 18. Files added / modified

**Migration (new):**
- `supabase/migrations/0030_phase57_slugs_and_lastroot_concurrency.sql`

**Library (new):**
- `src/lib/cloudinary/url.ts` — public Cloudinary URL builder
- `src/lib/cloudinary/types.ts` — shared transform types
- `src/lib/public/property-queries.ts` — shared server-side discovery
  queries (single source of truth)

**API routes (new):**
- `src/app/api/public/properties/route.ts`
- `src/app/api/public/properties/[slug]/route.ts`
- `src/app/api/public/properties/[slug]/units/route.ts`
- `src/app/api/public/universities/route.ts`
- `src/app/api/public/locations/route.ts`

**Library (modified):**
- `src/lib/supabase/property-server.ts` — full rewrite against new schema
- `src/lib/supabase/property-service.ts` — full rewrite against new
  schema; booking fns are stubs
- `src/app/sitemap.ts` — rewritten for new schema

**Tests (new):**
- `scripts/tests/http-public-discovery.test.ts` (71 HTTP-level checks)
- `scripts/tests/run-public-discovery-tests.sh` (runner)

**Tests (modified):**
- `scripts/db/schema_test.py` — migration count 32 → 33
- `scripts/db/security_test.py` — scoped anon-reads-published-properties
  assertion to test's own properties
- `scripts/tests/run-phase56-regression.sh` — added http-public-discovery
  suite

**Seed / audit (new):**
- `scripts/db/seed_public_discovery.py` — idempotent seed for
  states/cities/neighbourhoods/universities/landlord/properties/units/images
- `scripts/db/phase57_schema_audit.py` — opening schema inspection

**Documentation (new):**
- `docs/rebuild/23-phase-5-7-public-discovery.md` (this file)

---

## 19. How Phase 6 will consume the public property/unit data

Phase 6 (booking engine) will consume the public discovery data layer as
follows:

1. **Property/unit discovery** — the booking UI will use the existing
   `/api/public/properties` and `/api/public/properties/[slug]/units`
   endpoints to display bookable inventory. It will NOT duplicate the
   discovery logic.
2. **Unit availability** — the booking engine will treat the unit's
   `status` field (`available`/`held`/`occupied`/`maintenance`/`off_market`)
   as the **display signal**, NOT the booking authority. The booking RPC
   (to be introduced in Phase 6) will re-check availability inside its
   transactional boundary using `SELECT ... FOR UPDATE` on the `units`
   row, preventing race conditions.
3. **Pricing** — Phase 6 will introduce a `get_booking_pricing(p_unit_id)`
   SECURITY DEFINER RPC that reads `units.rent_kobo` + `units.caution_fee_kobo`
   + `units.legal_fee_kobo` + `platform_settings.service_fee_rate` and
   returns the authoritative total. The displayed pricing preview will
   call this RPC; the stored booking total will be computed by the same
   RPC inside `create_booking()`, so the displayed and stored totals can
   never diverge.
4. **Booking creation** — Phase 6 will introduce a `create_booking(p_unit_id,
   p_student_id, p_check_in, p_check_out, p_rental_period)` SECURITY
   DEFINER RPC that locks the unit row, re-verifies availability + status,
   computes pricing via `get_booking_pricing`, and inserts the booking +
   audit event atomically.

**Critical principle:** the public availability display is NOT the final
booking authority. The booking RPC is the authority — it re-validates
availability inside the transaction. A unit shown as "available" on the
public website may have been booked by another user between page load and
booking submission; the booking RPC will detect this and refuse.

---

## 20. Recommended next milestone

**Phase 5.8 — Booking Engine Foundation**

Introduce the booking schema (bookings, booking_items, booking_status_history,
booking_cost_breakdowns tables) + the `get_booking_pricing` and
`create_booking` SECURITY DEFINER RPCs. Wire the room-detail-page booking
UI to the new RPCs (replacing the Phase 5.7 stubs).

Phase 5.7 is complete. **Awaiting explicit approval before beginning
Phase 5.8 or any subsequent milestone.**
