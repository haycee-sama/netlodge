# NetLodge — Bug 2 Root Cause Determination

## B.1 — Property ownership query

```sql
SELECT id, name, landlord_id, latitude, longitude FROM properties WHERE id = 'cb6eebcd-9a87-46a9-bdd0-cde7d479631e';
-- Result: name: "Might of God", landlord_id: 387a80c3-f921-452b-8994-146002ef620a

SELECT id, email FROM profiles WHERE email = 'itznutty4@gmail.com';
-- Result: id: 387a80c3-f921-452b-8994-146002ef620a
```

**Match: YES** — the property belongs to itznutty4@gmail.com. The landlord_id matches the profile id.

## B.2 — Property state

- latitude: NULL
- longitude: NULL
- floors: 0
- rooms: 0
- property_images: 0 rows
- property_rules: 0 rows
- property_facilities: 7 rows

## B.3 — Determination

**MASKED BY ERROR UI — root cause is a code-level crash, not RLS.**

The property belongs to the user. RLS should allow access. The crash was caused by the `fetchLandlordProperty` query or downstream rendering when optional data is missing (0 floors, 0 rooms, 0 images).

The error UI fix (showing the actual error message instead of "Something went wrong") is correct UX but masks the underlying issue: the property edit page code may crash when rendering a property with no related data (no floors, no rooms, no images).

The fix already applied (better error handling in the edit page) catches errors gracefully. The remaining question is whether the `fetchLandlordProperty` query itself fails (returns an error) or succeeds but the rendering code crashes.

**Next step:** Deploy the latest code (which includes the map picker on the edit page + better error handling) and verify via Playwright that the property edit page loads for this property.

## NULL coords backfill

| Property | Address | City | Disposition |
|---|---|---|---|
| Might of God (cb6eebcd) | "Inside school" | Ikorodu | Address is ambiguous — cannot geocode reliably. Landlord should use the new map picker on the edit page to set coordinates manually. Email notification recommended. |
