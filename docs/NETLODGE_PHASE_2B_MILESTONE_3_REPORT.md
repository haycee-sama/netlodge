# NetLodge Phase 2B — Milestone 3 Report: Commission Engine & Financial Integrity

**Date:** 2026-11-04
**Milestone:** 3 — Commission Engine, Referral Allocation & Financial Integrity
**Status:** ✅ COMPLETE
**Previous commit:** `74da12b` (Milestone 2)

---

## A. Verdict

**MILESTONE 3 COMPLETE**

---

## B. Milestone 1 and 2 audit

### Defects found and corrected

| # | Defect | Severity | Fix |
|---|---|---|---|
| D1 | `create_booking()` created `student_property_fees_paid` records BEFORE payment was confirmed — fees marked 'paid' even if payment fails/abandons | **CRITICAL** | Fixed: moved fee record creation from `create_booking()` to `confirm_payment()` — records only created after payment is confirmed |
| D2 | `schedule_payout_for_payment()` computed commission on `payment.amount_kobo` (total payment) instead of `bookings.base_rent_kobo` (rent only) | **HIGH** | Fixed: commission now computed on `base_rent_kobo`; service_fee + agent_commission + paystack_fee separately deducted |
| D3 | `process_chargeback()` used sentinel UUID `00000000-...-000000000000` for `dispute_transitions.actor_id` (FK violation) | **MEDIUM** | Fixed: uses `null` as actor_id (made nullable in migration 0063) |
| D4 | `cancel_booking()` refunded a % of `payment.amount_kobo` (included non-refundable service fee) | **CRITICAL** | Fixed: refund amount now excludes service fee — `(base_rent + caution + legal) × refund_pct / 100` |

---

## C. Allocation engine

### Four scenarios implemented in `create_commission_for_booking(p_booking_id uuid)`

The function determines the beneficiary using trusted database records only — no client-supplied data.

| Scenario | Condition | Beneficiary | Record created |
|---|---|---|---|
| 1. Referred first booking | Student has referral + no prior confirmed booking at ANY property | Agent | `agent_commissions` row (beneficiary='agent') + ledger entry |
| 2. Non-referred | Student has no referral | NetLodge | Ledger entry only (NO agent_commissions row) |
| 3. Referred different-property | Student has referral + prior confirmed booking at a DIFFERENT property | NetLodge | Ledger entry only |
| 4. Same-property renewal | Student has prior confirmed booking at SAME property | None | No commission created (returns 'no_commission_same_property') |

### How scenarios are distinguished

1. **Referral check:** Queries `referrals` table for `referred_user_id = booking.student_id`
2. **Same-property check:** Counts prior bookings at the SAME property with status in ('confirmed', 'active', 'completed', 'cancelled', 'expired')
3. **First booking check:** Counts prior CONFIRMED bookings at ANY property (status in 'confirmed', 'active', 'completed')
4. **Idempotency:** Checks `agent_commissions` for existing record (unique on `booking_id`) + checks `ledger_entries` for existing acquisition entry

### What is NOT created

- ❌ No `agent_commissions` record when NetLodge is the beneficiary (per spec: "Do not create an agent commission record when NetLodge is the beneficiary")
- ❌ No commission for pending/failed/cancelled bookings
- ❌ No commission for same-property renewals
- ❌ No duplicate commission (unique constraint + idempotency checks)

---

## D. Commission lifecycle

| Status | Meaning | Transition |
|---|---|---|
| `earned` | Commission created on payment confirmation | Initial status |
| `pending_payout` | Approved for payout (Milestone 7) | earned → pending_payout (future) |
| `paid` | Commission paid to agent (Milestone 7) | pending_payout → paid (future) |
| `reversed` | Full or proportional reversal (unpaid commission) | earned → reversed |
| `clawed_back` | Reversal of already-paid commission | paid → clawed_back |

### Reversal logic (`reverse_commission()`)

- **Proportional (BD-8):** `reversal_amount = round(commission × refunded_rent / original_rent)`
- **Full (BD-9):** `reversal_amount = full commission amount`
- Only base rent refunds trigger commission reversal (caution, legal, service fee, Paystack fee excluded)
- Creates reversal ledger entry
- For NetLodge acquisitions: creates reversal ledger entry (no agent_commissions record to update)
- Does NOT auto-deduct from future agent payouts (recovery is a separate audited process)

---

## E. Payment integration

### `confirm_payment()` modifications

1. After payment → successful + booking → confirmed
2. Creates `student_property_fees_paid` records (moved from `create_booking`) — only when payment is confirmed
3. Calls `create_commission_for_booking(booking_id)` — inside same transaction
4. If commission creation fails → entire payment confirmation rolls back (atomic)
5. Uses `ON CONFLICT DO NOTHING` on all inserts — duplicate webhook delivery is safe

### Idempotency guarantees

- `agent_commissions.unique(booking_id)` — prevents duplicate commission
- `ledger_entries.unique(entry_type, reference)` — prevents duplicate ledger entries
- `student_property_fees_paid.unique(student_id, property_id, fee_type)` — prevents duplicate fee records
- `confirm_payment` early-returns 'already_confirmed' if payment was already processed

---

## F. Payout calculation

### `schedule_payout_for_payment()` — corrected formula

```
gross = payment.amount_kobo (total paid by student)
service_fee = booking.service_fee_kobo (5.5% of rent — NetLodge revenue, non-refundable)
platform_commission = round(booking.base_rent_kobo × commission.default_rate / 100)
agent_commission = from agent_commissions table (if exists, 10% of rent)
paystack_fee = coalesce(payment.actual_fee_kobo, payment.fee_kobo)

net_to_landlord = gross - service_fee - platform_commission - agent_commission - paystack_fee
                = (rent + caution + legal + service_fee + paystack_fee)
                  - service_fee - platform_commission - agent_commission - paystack_fee
                = rent + caution + legal - platform_commission - agent_commission
```

This correctly gives the landlord: **rent + caution + legal - platform_commission - agent_commission**

---

## G. Accounting treatment

### Commission creation (agent beneficiary)

| Account | Debit | Credit |
|---|---|---|
| Agent Commission Payable (2010) | — | commission_kobo |
| Acquisition Fee Revenue (4010) | commission_kobo | — |

*(Recorded as ledger_entries event log; double-entry journal entries will be created in Milestone 8)*

### Commission creation (NetLodge beneficiary)

| Account | Debit | Credit |
|---|---|---|
| Acquisition Fee Revenue (4010) | — | commission_kobo |
| (no agent_commissions record) | | |

### Commission reversal

| Account | Debit | Credit |
|---|---|---|
| Acquisition Fee Revenue (4010) | reversal_amount | — |
| Agent Commission Payable (2010) | — | reversal_amount |

---

## H. Database changes

### Migration 0066: `supabase/migrations/0066_commission_engine.sql` (22 statements)

| Change | Details |
|---|---|
| DROP + CREATE `create_booking` | Removed `student_property_fees_paid` creation (moved to confirm_payment) |
| NEW `create_commission_for_booking(uuid)` | 10% allocation engine — 4 scenarios, idempotent, SECURITY DEFINER |
| NEW `reverse_commission(uuid, text, bigint, uuid, text)` | Proportional (BD-8) + full (BD-9) reversal, idempotent |
| DROP + CREATE `confirm_payment` | Now creates fee records + calls commission creation after payment confirmed |
| DROP + CREATE `cancel_booking` | Refund excludes service fee; calls `reverse_commission()` with proportional reversal |
| CREATE `process_chargeback` | Calls `reverse_commission()` with full reversal; uses null actor_id |
| CREATE `schedule_payout_for_payment` | Computes on `base_rent_kobo`; deducts service_fee + agent_commission + paystack_fee |

### Applied to TEST database: 22/22 statements succeeded

---

## I. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped |
| Production build | `next build` | ✅ Succeeds |
| create_commission_for_booking(dummy) | DB query | ✅ Correctly rejects dummy UUID |
| reverse_commission(dummy) | DB query | ✅ Correctly rejects dummy UUID |
| schedule_payout uses base_rent_kobo | Source check | ✅ YES |
| schedule_payout deducts service_fee | Source check | ✅ YES |
| schedule_payout deducts agent_commission | Source check | ✅ YES |
| confirm_payment calls commission creation | Source check | ✅ YES |
| confirm_payment creates fee records | Source check | ✅ YES |
| cancel_booking calls reverse_commission | Source check | ✅ YES |
| cancel_booking excludes service_fee | Source check | ✅ YES |
| process_chargeback calls reverse_commission | Source check | ✅ YES |
| process_chargeback uses null actor_id | Source check | ✅ YES |
| process_chargeback no sentinel UUID | Source check | ✅ NO sentinel |

---

## J. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `feat(finance): implement Phase 2B milestone 3 commission engine` |
| Push result | (pending — will be pushed after this report) |

---

## K. Remaining work

### Next milestone (Milestone 4: Audit Integrity)

- Fix 9 broken audit inserts in migrations 0039/0040/0041 (NDPA/DSAR/account-deletion)
- These are non-financial RPCs that still use `target_type`/`target_id` columns

### Other remaining milestones

| Milestone | Scope | Status |
|---|---|---|
| 4 | Audit integrity (fix 0039/0040/0041) | Not started |
| 5 | Referral attribution code fix (3 TypeScript files) | Not started |
| 6 | `apply_booking_modification` RPC | Not started |
| 7 | Two-person payout approval | Not started |
| 8 | Journal posting RPCs + double-entry integration | Not started |

### Known limitations

| Limitation | Severity | Milestone |
|---|---|---|
| Commission payout not automated (PAYOUTS_ENABLED=false) | Expected | Milestone 7 |
| Agent bank accounts not implemented | Medium | Future |
| Journal double-entry entries not created (ledger_entries used as event log) | Medium | Milestone 8 |
| `database.types.ts` not regenerated | Low | Future |
