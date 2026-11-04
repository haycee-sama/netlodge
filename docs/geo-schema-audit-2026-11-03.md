# NetLodge — Geo Schema Audit (2026-11-03)

## 0.1 — Actual properties table schema (geo columns)

| Column | Type | Nullable | Default |
|---|---|---|---|
| latitude | numeric(10,7) | YES | — |
| longitude | numeric(10,7) | YES | — |

**Conclusion:** The DB uses `latitude`/`longitude` (standard PostGIS naming). There is NO `geo_lat` or `geo_lng` column. The initial diagnosis ("geo_lat doesn't exist") was correct — but the code also doesn't reference `geo_lat` anywhere, so there is no mismatch.

### Populated vs NULL

| Metric | Count |
|---|---|
| Total properties | 6 |
| latitude populated | 5 |
| longitude populated | 5 |
| latitude NULL | 1 |
| longitude NULL | 1 |

### Most recent 5 properties

| id | name | latitude | longitude | created_at |
|---|---|---|---|---|
| cb6eebcd… | Might of God | NULL | NULL | 2026-11-02 |
| d3369071… | Yaba Studios | 6.4870 | 3.3760 | 2026-10-28 |
| 61930c64… | Bariga Gardens | 6.8567 | 7.3956 | 2026-10-28 |
| c5bda53b… | Lions' Den Hostel | 6.8600 | 7.3900 | 2026-10-28 |
| 8c498217… | Akoka Heights Hostel | 6.5158 | 3.3898 | 2026-10-28 |

**Finding:** The 5 seeded properties (from migration 0016) have coordinates. The 1 user-created property ("Might of God") has NULL coordinates — because the property creation wizard does NOT capture latitude/longitude.

---

## 0.2 — Code reference audit

### grep for `geo_lat|geo_lng|geoLat|geoLng` in src/

**Result: ZERO matches.** No code references `geo_lat` or `geo_lng` anywhere. There is no naming mismatch.

### grep for `latitude|longitude` in src/

| File | Line | Name used | Direction | Affected feature | Fix required? |
|---|---|---|---|---|---|
| src/components/public/property-map.tsx | 31 | latitude/longitude | Read | Map filters properties with coords | No |
| src/components/public/property-map.tsx | 59 | latitude/longitude | Read | Map marker positions | No |
| src/components/public/property-card-adapter.tsx | 40-41 | latitude/longitude | Read | Property card adapter | No |
| src/lib/types/index.ts | 242-243 | latitude/longitude | Type | TypeScript Property interface | No |
| src/lib/types/index.ts | 311-312 | latitude/longitude | Type | TypeScript PropertyWithRelations | No |
| src/lib/supabase/property-server.ts | 13 | latitude/longitude | Read | Sensitive columns stripped from public responses | No |
| src/lib/supabase/property-service.ts | 23-24 | latitude/longitude | Type | PropertyService input | No |
| src/lib/supabase/database.types.ts | 66-67, 122-123 | latitude/longitude | Type | Generated DB types | No |
| src/lib/supabase/landlord-service.ts | 84-85 | latitude/longitude | Write | createProperty input | No |
| src/lib/supabase/landlord-service.ts | 118-119 | latitude/longitude | Write | createProperty insert | No |
| src/lib/supabase/landlord-service.ts | 164 | latitude/longitude | Write | updateProperty input | No |

### grep in migrations

| File | Name used | Notes |
|---|---|---|
| 0001_schema.sql | latitude/longitude | Authoritative — defines the columns |
| 0004_seed_data.sql | latitude/longitude | Universities seed data |
| 0016_seed_properties_unilag_unn.sql | latitude/longitude | Property seed data |
| 0028_security_hardening.sql | latitude/longitude | Stripped from public view |
| 0030_public_properties_view.sql | latitude/longitude | Excluded from public_properties view |

**Conclusion: ZERO naming mismatches.** All code and all migrations consistently use `latitude`/`longitude`. No fix needed for naming.

---

## 0.3 — Property creation wizard audit

### Wizard Step 2: Location

The wizard Step 2 ("Location") captures:
- City (text input)
- State (text input)
- University (dropdown)
- Neighbourhood (dropdown)
- Public address (text input)
- Private address (text input)

**MISSING: latitude and longitude.** The wizard has NO fields for coordinate capture. No map picker, no manual lat/lng inputs, no geocoding.

### createProperty service

The service accepts `latitude?: number` and `longitude?: number` as optional parameters and inserts them into the DB:
```ts
latitude: input.latitude || null,
longitude: input.longitude || null,
```

But the wizard form never passes these values — they're always `undefined`, so the DB always gets `null`.

### Root cause of NULL coordinates

**The property creation wizard does not capture geo-coordinates.** This is a form gap, not a schema mismatch or naming issue. Every property created through the wizard will have NULL latitude/longitude.

The 5 seeded properties have coordinates because they were inserted directly via SQL (migration 0016), not through the wizard.

---

## 0.4 — Standardization

**No standardization needed.** All code already uses `latitude`/`longitude` consistently. Option A (fix code to match DB) is already done — there's nothing to fix.

---

## 0.5 — Backfill plan for NULL coordinates

**Affected properties:** 1 ("Might of God", id: cb6eebcd)

Options:
1. **Add coordinate capture to the wizard** (preferred) — add a map picker to Step 2 that lets the landlord click to set coordinates. This fixes the root cause for all future properties.
2. **Manual backfill** — for the 1 existing property, the landlord can edit the property and set coordinates (once the edit form has the fields too).
3. **Geocoding** — use a geocoding service to look up coordinates from the address. Not recommended without human review (Nigerian addresses can be ambiguous).

**Recommended action:** Add a Leaflet map picker to the property wizard Step 2 AND the property edit page. The map should:
- Center on the selected university's coordinates as default
- Allow click-to-set-marker
- Display the coordinates in read-only fields below the map
- Pass latitude/longitude to createProperty/updateProperty

---

## Bug 2 root cause determination

### Property cb6eebcd ("Might of God")

- **landlord_id:** 387a80c3 (email: itznutty4@gmail.com)
- **verification_status:** approved
- **latitude/longitude:** NULL
- **floors:** 0
- **rooms:** 0

The property edit page crash was NOT caused by geo_lat/geo_lng mismatch (those names don't exist in code or DB). The crash was caused by either:

1. **RLS blocking access** — if the signed-in user is not the property's landlord, the query returns 0 rows → `fetchLandlordProperty` returns error → page shows error card (now fixed with better error UI).
2. **Missing related data** — the property has 0 floors, 0 rooms, 0 images. Some code paths might assume these exist and crash on `.map()` of null.

**Determination:** Bug 2 was NOT a geo-coordinate issue. It was either RLS (permissions) or null-related-data. The error UI fix (showing the actual error message) is the correct first step. If the property genuinely belongs to the signed-in landlord and still shows an error, the root cause is in the `fetchLandlordProperty` query or a downstream null reference — which requires browser testing to confirm.

**The property edit page now handles errors gracefully** — it shows the actual error message instead of "Something went wrong". If RLS blocks access, it shows "Property not found" (because RLS returns 0 rows, not an error). This is the correct behavior.
