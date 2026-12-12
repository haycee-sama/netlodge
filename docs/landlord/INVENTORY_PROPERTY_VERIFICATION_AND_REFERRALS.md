# Landlord inventory, property verification and referrals

## 1. Bulk room inventory

Landlords can generate rooms in one atomic operation from the property workspace:

- Add up to 20 floors.
- Give each floor a label and numeric level (basement through level 100).
- Generate 1–100 rooms per floor, up to 500 rooms in one operation.
- Set a floor-specific room prefix and starting number.
- Set shared room defaults: type, capacity, annual rent, caution fee, legal fee and availability date.
- Prices are entered in naira in the UI and converted to kobo before submission.
- Floor levels and generated room names must be unique, including against existing inventory.

The API validates the complete payload. The database function validates it again and creates floors and rooms in one transaction. A failed batch creates no partial inventory. The function runs as the authenticated caller and relies on floor/unit RLS policies; only the owning landlord with the inventory permission can use it.

Relevant API:
- `POST /api/v1/landlord/properties/:propertyId/units/bulk`

## 2. Landlord identity vs property verification

Landlord identity is a one-time personal verification. The landlord identity case requires identity evidence only. Once the landlord profile is approved, a second personal identity case is not created.

Each property has its own separate verification case, linked by `entity_property_id`. It requires:
- Proof of ownership **or** authority to let.
- Proof of that property's address.

The property evidence is uploaded into the private verification-evidence bucket and reviewed document by document. A rejected document must include a reason; the landlord replaces only that evidence type. Approved documents remain approved while the replacement is reviewed.

A property's verification state does not carry over to another property. The latest case for that property is the only case that can authorise public discovery. The Verification Officer reviews individual documents; final case approval remains with the authorised senior administrator.

Property state transitions:
- Draft -> Pending verification -> Under review.
- Document correction -> Resubmission required -> Pending verification.
- Final approval -> Verified.
- The landlord then uses **Publish listing**. Publishing also requires a complete listing, at least one photo and at least one available room.
- Rejection keeps the property hidden. A new property case can be prepared with corrected evidence.

Public RLS now requires the property's own latest approved case and approved latest versions of its required documents, in addition to the published status. Public room reads are limited to available, non-deleted rooms. Private owners/assigned operations staff retain their authorised inventory view.

Relevant APIs:
- `POST /api/v1/landlord/properties/:propertyId/verification`
- `GET /api/v1/landlord/properties/:propertyId/verification`
- `POST /api/v1/landlord/properties/:propertyId/verification/documents`
- `POST /api/v1/landlord/properties/:propertyId/submit`
- `POST /api/v1/landlord/properties/:propertyId/publish`

## 3. Referral attribution foundation

Student, landlord and agent accounts each have a referral link in their own dashboard. Links use:

`/register?ref=REFERRAL_CODE`

The registration page passes the code as signup metadata. The auth-user database trigger resolves the code against the trusted `referral_codes` table, blocks self-referrals, and creates one immutable referral attribution for the new account. Invalid codes never block registration.

A first-booking event is recorded only after the referred student's first confirmed booking has a provider-verified successful payment. A unique constraint on the referred user means later bookings—whether in the same year or future academic years—do not create more referral conversions. The referrer sees the first successful booking date in their dashboard.

**The reward policy is deliberately not finalised.** The current implementation tracks the attribution and first successful booking only. It does not promise a 10% commission or a threshold-based reward. New referral rows remain pending until the first successful booking, then become locked; this also prevents the existing 10% referrer allocation branch from accruing a reward while the business decision is pending. Existing historical ledger/payout records are not deleted.

## 4. Public discovery and mobile UX

- Search returns properties with available, non-deleted rooms and applies unit type/price filters to that available inventory.
- Property detail loads real floor data and shows rooms grouped by floor, with a fallback group for older rooms that have no floor assignment.
- Empty availability has a clear state rather than an empty room grid.
- Mobile search filters use a full-width bottom sheet.
- Room detail has a sticky mobile booking bar and a desktop-sticky booking panel.
- Direct public room detail is limited to available, non-deleted rooms.

## 5. Deployment and validation boundary

All new migrations were applied and smoke-tested against the NetLodge TEST Supabase project only. No production migration or Vercel deployment was performed. Authenticated rollback-only tests cover bulk inventory creation, property case preparation and denial of inventory creation by a student. Full browser and authenticated HTTP end-to-end checks still require a non-rate-limited preview environment.
