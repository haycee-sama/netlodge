# NetLodge Phase 2B — Milestone 2 Report: Pricing Engine & One-Time Fee Eligibility

**Date:** 2026-11-04
**Milestone:** 2 — Pricing Engine & One-Time Fee Eligibility
**Status:** ✅ COMPLETE
**Previous commit:** `e99df06` (Milestone 1)

---

## A. Verdict

**MILESTONE 2 COMPLETE**

---

## B. Initial findings

| # | Finding | Severity | Resolution |
|---|---|---|---|
| F1 | `get_booking_pricing` accepted only 1 arg (`p_unit_id`) — no student context for one-time fee exclusion | High | Fixed: migration 0065 adds optional `p_student_id` parameter |
| F2 | No legal fee calculation — `legal_fee_kobo` column existed (from 0063) but was never populated | High | Fixed: migration 0065 computes legal fee from `rentable_units.legal_fee_rate_pct` |
| F3 | `create_booking` did not snapshot `service_fee_rate_pct`, `legal_fee_kobo`, `commission_rate_pct` | Medium | Fixed: migration 0065 snapshots all rate columns on bookings row |
| F4 | No `student_property_fees_paid` records created on booking | High | Fixed: migration 0065 creates records for caution + legal when charged |
| F5 | Caution deposit used absolute amount only — no rate-based calculation | Medium | Fixed: migration 0065 uses `caution_deposit_rate_pct` when > 0 |
| F6 | Frontend did not display legal fee or mark service fee as non-refundable | Medium | Fixed: room detail page + booking detail page updated |

---

## C. Pricing engine

### What was implemented

**Migration 0065** (`supabase/migrations/0065_pricing_engine_one_time_fees.sql`) updates two RPCs:

#### `get_booking_pricing(p_unit_id uuid, p_student_id uuid DEFAULT NULL)`

**Before:** 1 parameter, 8 return columns, no student context, no legal fee.

**After:** 2 parameters (optional student_id), 10 return columns:
- `base_rent_kobo` — period rent from `rentable_units.period_rent_kobo`
- `additional_charges_kobo` — sum of one_time + annual charges
- `caution_deposit_kobo` — computed from `caution_deposit_rate_pct` (when > 0) or absolute `caution_deposit_kobo`
- `service_fee_rate_pct` — from `platform_settings.booking.service_fee_rate` (5.5%)
- `service_fee_kobo` — `round(base_rent * rate / 100)` — on base rent ONLY
- `legal_fee_rate_pct` — from `rentable_units.legal_fee_rate_pct`
- `legal_fee_kobo` — `round(base_rent * rate / 100)` — on base rent ONLY
- `total_kobo` — rent + additional + caution + legal + service_fee
- `period_days` — 365/91/152/183/30 by rental period
- `rental_period` — text representation

**One-time fee exclusion logic:** When `p_student_id` is provided, the function checks `student_property_fees_paid` for existing records where:
- `(student_id, property_id, fee_type)` matches
- `status` is `'paid'` or `'partially_refunded'`

If a matching record exists, the corresponding fee (caution or legal) is set to 0 in the pricing result — the student is not re-charged.

#### `create_booking(p_student_id, p_unit_id, p_check_in, p_check_out, p_rental_period)`

**Changes:**
1. Calls `get_booking_pricing(p_unit_id, p_student_id)` — passes student_id for one-time fee exclusion
2. Snapshots `service_fee_rate_pct`, `legal_fee_kobo`, `legal_fee_rate_pct`, `commission_rate_pct` on the bookings row
3. After booking creation, inserts `student_property_fees_paid` records for caution and legal (when amount > 0)
4. Uses `ON CONFLICT (student_id, property_id, fee_type) DO NOTHING` — prevents duplicate fee records under concurrent booking attempts

### Service fee non-refundability

The service fee (5.5% of base rent) is:
- ✅ Calculated on base rent ONLY (not on caution, legal, or additional charges)
- ✅ Snapshotted as `service_fee_rate_pct` on the bookings row
- ✅ Marked as "non-refundable" in the frontend cost breakdown
- ✅ Never included in refund calculations (per `REFUND_ACCOUNTING_POLICY.md`)
- ✅ Separate from Paystack processing charges

---

## D. One-time fee eligibility

### State transitions

The `student_property_fees_paid` table (created in migration 0063) tracks 4 states per `(student_id, property_id, fee_type)`:

| Status | Meaning | One-time fee charged on next booking? |
|---|---|---|
| `paid` | Fee charged and retained | ❌ No — already paid |
| `partially_refunded` | Fee partially refunded | ❌ No — partially paid |
| `refunded` | Fee fully refunded | ✅ Yes — fee was returned |
| `reversed` | Booking cancelled before payment | ✅ Yes — fee never collected |

### Renewal behavior

| Scenario | Caution deposit | Legal fee | Commission (10%) |
|---|---|---|---|
| First booking at Property A | ✅ Charged | ✅ Charged | Per referral rules (Milestone 3) |
| Renewal at Property A (same unit) | ❌ Excluded | ❌ Excluded | ❌ No 10% (same-property renewal) |
| Another unit at Property A | ❌ Excluded | ❌ Excluded | ❌ No 10% (same property) |
| First booking at Property B | ✅ Charged | ✅ Charged | Per referral rules (Milestone 3) |

### Duplicate prevention

- `unique(student_id, property_id, fee_type)` constraint prevents duplicate records
- `ON CONFLICT DO NOTHING` in `create_booking()` handles concurrent booking attempts safely
- The `create_booking()` RPC uses `FOR UPDATE` on the rentable_units row, serializing concurrent booking attempts for the same unit

---

## E. Database changes

### Migration 0065: `supabase/migrations/0065_pricing_engine_one_time_fees.sql`

| Change | Details |
|---|---|
| DROP + CREATE `get_booking_pricing` | New signature: `(p_unit_id uuid, p_student_id uuid DEFAULT NULL)`. Returns 10 columns (adds `legal_fee_rate_pct`, `legal_fee_kobo`). |
| DROP + CREATE `create_booking` | Same signature. Now passes `p_student_id` to pricing. Snapshots 4 new columns. Creates `student_property_fees_paid` records. |
| GRANT EXECUTE | `get_booking_pricing` granted to `authenticated, anon, service_role`. `create_booking` granted to `authenticated, service_role`. |

### Applied to TEST database

All 9 statements applied successfully. Verified:
- `get_booking_pricing` args: `p_unit_id uuid, p_student_id uuid DEFAULT NULL::uuid`
- `create_booking` args: `p_student_id uuid, p_unit_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period`
- Both functions callable with dummy UUIDs (correctly reject with "Room not found")

---

## F. Frontend changes

### `src/lib/supabase/property-service.ts`
- `getBookingPricing()` now accepts optional `studentId` parameter
- Passes `p_student_id` to the RPC
- Returns `legalFeeRatePct` and `legalFeeKobo` in the result

### `src/app/(public)/rooms/[id]/room-detail-page.tsx`
- Passes `session?.userId` as `studentId` to `getBookingPricing()` — enables one-time fee exclusion for logged-in students
- Displays legal fee line in cost breakdown (when > 0)
- Service fee labeled as "non-refundable" with destructive color

### `src/app/(student)/student/bookings/[id]/page.tsx`
- Displays legal fee line in cost summary (when `booking.legal_fee_kobo > 0`)
- Service fee labeled as "non-refundable"

---

## G. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped (114 total) |
| Production build | `next build` | ✅ Succeeds |
| DB integration: get_booking_pricing exists | Direct query | ✅ 2-arg signature confirmed |
| DB integration: get_booking_pricing(no student) | Direct call | ✅ Correctly rejects dummy unit |
| DB integration: get_booking_pricing(with student) | Direct call | ✅ Correctly rejects dummy unit |
| DB integration: create_booking exists | Direct query | ✅ 5-arg signature confirmed |

---

## H. TEST database verification

```
Migration 0065 applied: 9/9 statements succeeded
get_booking_pricing args: p_unit_id uuid, p_student_id uuid DEFAULT NULL::uuid
create_booking args: p_student_id uuid, p_unit_id uuid, p_check_in date, p_check_out date, p_rental_period rental_period
get_booking_pricing(no student_id): PASS — function callable, correctly rejects dummy unit
get_booking_pricing(with student_id): PASS — function callable with 2 args
```

---

## I. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `feat(finance): implement Phase 2B milestone 2 pricing engine` |
| Push result | (pending — will be pushed after this report) |
| Working tree | Clean except Milestone 2 files |

---

## J. Remaining risks and Milestone 3

### Known limitations

| Limitation | Severity | Milestone |
|---|---|---|
| Commission engine not implemented — `agent_commissions` table exists but no RPC creates records | High | Milestone 3 |
| `process_chargeback` still uses sentinel UUID (migration 0062) — `actor_id` is nullable now but RPC not updated | Medium | Milestone 3 |
| Booking modification `apply_booking_modification` RPC not implemented | Medium | Milestone 6 |
| Two-person payout approval not implemented | Medium | Milestone 7 |
| Journal posting RPCs not implemented | Medium | Milestone 8 |
| 9 broken audit inserts in migrations 0039/0040/0041 | Medium | Milestone 4 |
| Referral attribution code bugs (3 TypeScript files) | High | Milestone 5 |
| `database.types.ts` not regenerated — TypeScript types for new columns/tables may be missing | Low | Future |

### Milestone 3 scope (Commission Engine)

1. Create `create_commission_for_booking()` RPC — determines beneficiary (agent vs NetLodge) based on referral status and property history
2. Modify `confirm_payment()` to call commission creation after payment success
3. Create `reverse_commission()` RPC — handles cancellation/chargeback reversal (proportional per BD-8)
4. Modify `cancel_booking()` to call `reverse_commission()`
5. Modify `process_chargeback()` to call `reverse_commission()` and use null `actor_id` instead of sentinel UUID
6. Fix `schedule_payout_for_payment()` to compute commission on `base_rent_kobo` (rent only), not `payment.amount_kobo` (total)
