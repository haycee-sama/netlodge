# NetLodge Phase 2B — Milestone 6 Report: Booking Modification Engine

**Date:** 2026-11-04
**Milestone:** 6 — Booking Modification Engine
**Status:** ✅ COMPLETE
**Previous commit:** `8ded395` (Milestone 5)

---

## A. Verdict

**MILESTONE 6 COMPLETE**

---

## B. Milestone 5 verification

Independently verified Milestone 5 referral fixes:

| Check | Result |
|---|---|
| `auth-service.ts` uses `referred_user_id` (not `student_id`) | ✅ Verified |
| `auth-service.ts` uses `"signed_up"` (not `"registered"`) | ✅ Verified |
| `auth-service.ts` has self-referral check | ✅ Verified |
| `auth-service.ts` has agent eligibility check | ✅ Verified |
| `referral/click/route.ts` uses admin client + agent role check | ✅ Verified |
| `agent/referrals/route.ts` no fabricated fallback code | ✅ Verified |

**Referral uniqueness:** The `referrals` table has `unique(agent_id, referred_user_id)` which prevents duplicate pairs. However, a student could theoretically be attributed to two different agents (two rows with different agent_ids but same referred_user_id). This is mitigated by the `ON CONFLICT DO NOTHING` in the insert — the first successful insert wins. A future migration could add a partial unique index on `referred_user_id` where `status in ('signed_up', 'booked', 'completed')` to enforce one active attribution per student. This is documented as a known limitation.

---

## C. Existing booking architecture

The `booking_modifications` table (migration 0043) and three RPCs existed but were **completely non-functional**:

1. `request_booking_modification()` — called 3-arg `get_booking_pricing(unit_id, check_in, check_out)` which doesn't exist (current signature is 2-arg). Would throw at runtime.
2. `approve_booking_modification()` — used broken audit insert (`target_type`). Would throw at audit insert.
3. `reject_booking_modification()` — same broken audit insert.
4. `apply_booking_modification()` — **did not exist**. Approved modifications were never applied to the booking row.

---

## D. Modification engine

### Migration 0068: `supabase/migrations/0068_booking_modification_engine.sql` (16 statements)

**4 RPCs fixed/created:**

| RPC | Status | Changes |
|---|---|---|
| `request_booking_modification` | Fixed | Uses correct 2-arg `get_booking_pricing(unit_id, student_id)`; uses `record_audit()`; allows 'confirmed' and 'active' bookings |
| `approve_booking_modification` | Fixed | Uses `record_audit()`; **automatically calls `apply_booking_modification()`** after approval |
| `reject_booking_modification` | Fixed | Uses `record_audit()` |
| `apply_booking_modification` | **NEW** | The missing RPC that applies approved modifications |

### `apply_booking_modification(p_modification_id uuid)` behavior:

1. Loads modification (FOR UPDATE) — must be 'approved'
2. Idempotency: returns 'already_applied' if `applied_at` is set
3. Loads booking (FOR UPDATE) — locks against concurrent modifications
4. Verifies booking is 'confirmed' or 'active'
5. Checks room availability for new dates (excluding current booking)
6. Recalculates pricing using `get_booking_pricing(unit_id, student_id)` — authoritative
7. Updates booking: check_in, check_out, all pricing snapshot columns
8. Handles price difference:
   - **Price increase:** Outstanding increases (student pays more via existing payment flow)
   - **Price decrease:** Creates refund record for the difference, **excluding service fee** (non-refundable)
   - **Commission reversal:** If base rent decreased, calls `reverse_commission()` proportionally
9. Updates modification status to 'applied' + sets `applied_at`
10. Records audit event with before/after data

### Supported modification types

| Type | Supported | Notes |
|---|---|---|
| Date change | ✅ | Student requests new check-in/check-out dates |
| Duration change | ✅ | Same unit, different dates |
| Unit change | ❌ | Not supported by current product |
| Rent change | ❌ | Rent is derived from unit, not independently settable |

### Approval requirements

- Student requests modification → status `pending_landlord_approval`
- Landlord approves → status `approved` → **automatically applied**
- Landlord rejects → status `rejected`
- Expires after 48 hours → status `expired`

---

## E. Pricing and financial integrity

### Service fee treatment
- Service fee is recalculated from `get_booking_pricing` (current rate)
- If new service fee < old service fee: the difference is **NOT refunded** (non-refundable)
- If new service fee > old service fee: the difference is added to outstanding

### Commission treatment
- If base rent decreased: proportional commission reversal via `reverse_commission('proportional', rent_diff)`
- If base rent increased: no additional commission (same-property modification doesn't trigger new 10%)
- If base rent unchanged: no commission adjustment

### Caution deposit
- Recalculated from current `caution_deposit_rate_pct`
- If new caution < old caution: difference is refundable (included in refund amount)
- If new caution > old caution: difference added to outstanding

### Legal fee
- Recalculated from current `legal_fee_rate_pct`
- Per BD-3: non-refundable after agreement preparation
- For modifications: treated as recalculated (new legal fee replaces old in total)

---

## F. Payment and refund integration

### Price increase (student owes more)
- `outstanding_kobo` is updated to reflect the new total minus `paid_kobo`
- Student initiates a new payment via the existing `/api/payments/initiate` flow
- No new payment record created by the modification itself

### Price decrease (student owed refund)
- Creates a `refunds` record with status 'requested'
- Refund amount = `abs(price_diff - service_fee_diff)` — **excludes service fee**
- If base rent decreased: calls `reverse_commission('proportional', rent_diff)`
- Refund is processed through the existing refund workflow (not auto-executed)

---

## G. Commission and payout integrity

- **No duplicate commission:** Modification doesn't create new commission — it's the same booking
- **Proportional reversal:** If rent decreased, commission is proportionally reversed
- **Payout adjustment:** If a payout was already scheduled, it's NOT automatically adjusted (future milestone)
- **Service fee retained:** Non-refundable service fee is never refunded or reversed

---

## H. Security and concurrency

### Authorization
- `request_booking_modification`: Only the booking student (`auth.uid() = student_id`)
- `approve_booking_modification`: Only the property landlord or admin
- `reject_booking_modification`: Only the property landlord or admin
- `apply_booking_modification`: Called by `approve_booking_modification` (internal) or service_role

### Concurrency
- `FOR UPDATE` on `booking_modifications` row — serializes concurrent modification requests
- `FOR UPDATE` on `bookings` row — serializes concurrent modifications to the same booking
- Idempotency: `applied_at` timestamp — second call returns 'already_applied'

### RLS
- `booking_modifications` inherits existing RLS policies from migration 0043

---

## I. Database changes

### Migration 0068: `supabase/migrations/0068_booking_modification_engine.sql`

| Change | Details |
|---|---|
| DROP + CREATE `request_booking_modification` | Fixed 2-arg pricing call + record_audit |
| DROP + CREATE `approve_booking_modification` | Fixed record_audit + auto-calls apply |
| DROP + CREATE `reject_booking_modification` | Fixed record_audit |
| NEW `apply_booking_modification` | Applies approved modifications atomically |

**Applied to TEST database: 16/16 statements succeeded.**

---

## J. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped |
| Production build | `next build` | ✅ Succeeds |
| All 4 RPCs use record_audit | DB query | ✅ 4/4 verified |
| No target_type in any RPC | DB query | ✅ 4/4 clean |
| apply_booking_modification(dummy) | DB query | ✅ Correctly rejects dummy |
| request_booking_modification uses 2-arg pricing | Source check | ✅ Verified |

---

## K. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `feat(bookings): implement secure booking modification engine` |
| Push result | (pending) |

---

## L. Remaining work

### Next milestone (Milestone 7: Two-Person Payout Approval)
- Modify `approve_payout()` for dual approval above ₦1,000,000 threshold
- Self-approval prevention for all payouts
- Second approver column (`approved_by_2`)

### Other remaining
| Milestone | Scope | Status |
|---|---|---|
| 7 | Two-person payout approval | Not started |
| 8 | Journal posting RPCs + double-entry | Not started |

### Known limitations
| Limitation | Severity | Milestone |
|---|---|---|
| Payout not auto-adjusted after modification | Medium | Future |
| Unit changes not supported | Low | Product decision |
| `referrals` could allow multiple attributions per student (no partial unique index) | Medium | Future migration |
