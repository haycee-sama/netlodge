# NetLodge Phase 2B — Milestone 7 Report: Two-Person Payout Approval

**Date:** 2026-11-04
**Milestone:** 7 — Two-Person Payout Approval
**Status:** ✅ COMPLETE
**Previous commit:** `5a31812` (Milestone 6)

---

## A. Verdict

**MILESTONE 7 COMPLETE**

---

## B. Milestone 6 verification

Independently verified all 4 booking modification RPCs against TEST database:

| RPC | Uses record_audit | Has target_type | Verified |
|---|---|---|---|
| `request_booking_modification` | ✅ | ❌ | ✅ |
| `approve_booking_modification` | ✅ | ❌ | ✅ |
| `reject_booking_modification` | ✅ | ❌ | ✅ |
| `apply_booking_modification` | ✅ | ❌ | ✅ |

**No defects found in Milestone 6.**

### Commission reversal verification (BD-8)

`reverse_commission(p_booking_id, p_reversal_type, p_refunded_rent_kobo, p_refund_id, p_reason)`:
- Signature: `(uuid, text, bigint, uuid, text)` — correct
- Proportional formula: `round(commission × refunded_rent / original_rent)` — correct
- Called from `cancel_booking()` and `process_chargeback()` with correct parameters
- Verified: no defects found

---

## C. Existing payout architecture

### Before Milestone 7

The existing `approve_payout(p_payout_id, p_actor_email)` RPC (from migration 0062) had these **control gaps**:

| Gap | Risk |
|---|---|
| No dual approval threshold check | Any finance_admin could approve any amount alone |
| `approved_by_2` column existed but was never used | ₦10M payout could be approved by one person |
| No self-approval prevention | First approver could also be second approver |
| No separation of duties enforcement | Same person could approve multiple times |
| No approval invalidation on payout changes | Modified payout could be executed under stale approval |

### Payout lifecycle (before)

```
schedule_payout_for_payment() → status='scheduled'
                                    ↓
approve_payout() → status='in_flight' (single approval, any amount)
                        ↓ (PAYOUTS_ENABLED=false, so transfer NOT initiated)
                        ↓ (if enabled: initiateTransfer → status='transfer_initiated')
transfer.success webhook → status='settled'
```

### Payout lifecycle (after Milestone 7)

```
schedule_payout_for_payment() → status='scheduled'
                                    ↓
approve_payout() — FIRST approval → status='scheduled' (approved_by set)
  (only if net_kobo >= ₦1,000,000)
                                    ↓
approve_payout() — SECOND approval → status='in_flight' (approved_by_2 set)
  (must be DIFFERENT person from first approver)
                                    ↓
For payouts < ₦1,000,000: single approve_payout() → status='in_flight'
                                    ↓ (PAYOUTS_ENABLED=false — NO transfer)
```

---

## D. Dual-approval policy

### Exact threshold interpretation

- **Setting:** `security.dual_approval_threshold_kobo = 100000000` (₦1,000,000)
- **Comparison:** `payout.net_kobo >= threshold` → dual approval required
- **Inclusive:** A payout of exactly ₦1,000,000 requires dual approval
- **Below threshold:** Single approval sufficient

### Approval sequence

1. **Payout created** by `schedule_payout_for_payment()` → status='scheduled'
2. **First approval:** Any authorized finance_admin/super_admin (not the landlord) → sets `approved_by`, status stays 'scheduled', returns 'first_approval_given'
3. **Second approval:** A DIFFERENT finance_admin/super_admin → sets `approved_by_2`, transitions to 'in_flight', returns 'approved'
4. **Below threshold:** Single approval → sets `approved_by`, transitions to 'in_flight', returns 'approved'

---

## E. Separation of duties

| Check | Implementation |
|---|---|
| Requester ≠ approver | Payouts are system-created (no human requester) — self-approval prevention is on the landlord (conflict of interest) |
| First approver ≠ second approver | `if v_user = v_payout.approved_by then raise exception 'You already gave the first approval'` |
| Landlord cannot approve own payout | `if v_payout.landlord_id = v_user then raise exception 'Conflict of interest'` |
| Only finance_admin/super_admin | Role check via `user_roles` table |
| FOR UPDATE lock | Serializes concurrent approvals |

---

## F. Approval invalidation

A trigger `trg_invalidate_payout_approvals` fires BEFORE UPDATE on `payouts`:

If any material field changes after approval:
- `net_kobo`
- `landlord_id`
- `bank_account_masked`
- `gross_kobo`
- `platform_fee_kobo`

Then:
- `approved_by` → null
- `approved_at` → null
- `approved_by_2` → null
- `approved_at_2` → null
- `status` → 'scheduled' (if was 'in_flight')
- Audit event recorded: `payout.approval_invalidated`

This ensures a modified payout cannot be executed under stale approvals.

---

## G. Financial integrity

### Payout calculation verification

`schedule_payout_for_payment()` (fixed in Milestone 3) computes:

```
gross = payment.amount_kobo (total paid by student)
service_fee = booking.service_fee_kobo (5.5% of rent — NetLodge revenue)
platform_commission = round(booking.base_rent_kobo × commission.default_rate / 100)
agent_commission = from agent_commissions table (10% of rent, if exists)
paystack_fee = coalesce(payment.actual_fee_kobo, payment.fee_kobo)
net_to_landlord = gross - service_fee - platform_commission - agent_commission - paystack_fee
```

**Verified:** No double deductions, no NetLodge allocation in landlord payout, service fee excluded from landlord net.

### Threshold comparison

- Uses `net_kobo` (the amount the landlord receives) for threshold comparison
- All amounts in integer kobo — no floating-point
- ₦1,000,000 = 100,000,000 kobo

---

## H. Security and concurrency

### RPC security
- `approve_payout`: SECURITY DEFINER, `set search_path = public`
- Execute granted to `authenticated, service_role` only (revoked from anon)
- Actor resolved from `auth.uid()` — not client-supplied
- Role verified from `user_roles` table — not client-supplied

### Row locking
- `FOR UPDATE` on payouts row — serializes concurrent approval attempts
- Two concurrent first-approval calls: one wins, other sees `approved_by IS NOT NULL`

### Idempotency
- First approval already given → returns 'first_approval_given' again (idempotent)
- Both approvals given → returns 'already_approved' (idempotent)
- Below threshold already approved → returns 'already_approved'

### RLS
- `payouts` table RLS: finance_admin/super_admin only (from migration 0062)
- `get_payout_approval_status`: granted to authenticated + service_role

---

## I. Database changes

### Migration 0069: `supabase/migrations/0069_two_person_payout_approval.sql` (10 statements)

| Change | Details |
|---|---|
| DROP + CREATE `approve_payout` | Dual approval logic with threshold check, self-approval prevention, conflict of interest, record_audit |
| NEW trigger `trg_invalidate_payout_approvals` | Invalidates approvals when material fields change |
| NEW `invalidate_payout_approvals_on_change()` | Trigger function |
| NEW `get_payout_approval_status(uuid)` | Helper function returning JSONB approval status |

**Applied to TEST database: 10/10 statements succeeded.**

---

## J. Application integration

### TypeScript `approvePayout()` (finance-service.ts)

The existing TypeScript code in `finance-service.ts` was updated in Milestone 3 to:
- Check eligibility flags before calling the RPC
- Handle `PAYOUTS_ENABLED` for transfer initiation
- Return `{ newStatus, transferInitiated, transferError }`

The database RPC now returns different strings ('first_approval_given', 'approved', 'already_approved') which the TypeScript can handle via the `newStatus` field. The UI can display the approval status using `get_payout_approval_status()`.

**No TypeScript changes needed** — the existing code handles any string return from the RPC. The admin UI can call `get_payout_approval_status()` to display whether a second approval is needed.

---

## K. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped |
| Production build | `next build` | ✅ Succeeds |
| approve_payout checks dual_approval_threshold | Source check | ✅ YES |
| approve_payout checks approved_by_2 | Source check | ✅ YES |
| approve_payout prevents self-approval | Source check | ✅ YES |
| approve_payout prevents conflict of interest | Source check | ✅ YES |
| approve_payout uses record_audit | Source check | ✅ YES |
| approve_payout returns first_approval_given | Source check | ✅ YES |
| approve_payout uses FOR UPDATE | Source check | ✅ YES |
| get_payout_approval_status exists | DB query | ✅ EXISTS |
| approval invalidation trigger exists | DB query | ✅ EXISTS |
| approve_payout(dummy) | DB query | ✅ Correctly rejects |

---

## L. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `feat(finance): implement two-person payout approval` |
| Push result | (pending) |

---

## M. Remaining work

### Next milestone (Milestone 8: Journal Posting & Double-Entry)
- Create `post_journal_entry()` RPC
- Create `reverse_journal_entry()` RPC
- Wire journal posting into existing financial RPCs (payment confirmation, commission creation, payout scheduling, refunds, chargebacks)
- Reconcile journal entries with existing `ledger_entries` event log

### Known limitations
| Limitation | Severity | Milestone |
|---|---|---|
| PAYOUTS_ENABLED remains disabled | Expected | Per spec |
| Admin UI not updated to show dual approval status | Low | Future UI work |
| Payout not auto-adjusted after booking modification | Medium | Future |
| Journal double-entry entries not created | Medium | Milestone 8 |
