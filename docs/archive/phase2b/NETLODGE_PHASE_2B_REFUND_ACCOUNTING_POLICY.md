# NetLodge Phase 2B — Refund Accounting Policy

**Date:** 2026-11-04
**Status:** Policy proposal — awaiting owner approval
**Critical rule:** NetLodge service fee is **NON-REFUNDABLE**

---

## 1. Component-based refund architecture

Every booking payment is composed of individual financial components. The refund system treats each component independently — the total payment is NOT a single refundable amount.

### 1.1 Financial components per booking

| # | Component | Calculation base | Who receives it | Economic owner | Refundable? | Refund cost bearer |
|---|---|---|---|---|---|---|
| 1 | Base rent | rentable_units.period_rent_kobo | Landlord (via payout) | Landlord | ✅ Yes (by policy tier) | Depends on cancellation reason |
| 2 | NetLodge service fee | 5.5% × base rent | NetLodge | NetLodge | ❌ **NON-REFUNDABLE** | N/A — retained by NetLodge |
| 3 | Agent commission / acquisition fee | 10% × base rent | Agent (if referred first booking) or NetLodge | Agent or NetLodge | Conditional — reversed only if booking is fully reversed (chargeback) | Reversed from recipient |
| 4 | Caution deposit | landlord-defined % × base rent | Landlord (via payout) | Student (refundable liability) | ✅ Yes (if no damage) | Landlord (held by landlord per confirmed rule) |
| 5 | Legal fee | landlord-defined % × base rent | Landlord (via payout) | Landlord | **OUTSTANDING DECISION (BD-3)** | TBD |
| 6 | Paystack processing fee | Paystack schedule (1.5%+₦100 capped, etc.) | Paystack | Paystack | ❌ Not auto-refunded | Not refunded without approved policy |
| 7 | Additional charges | additional_charges table (label + amount) | Landlord (via payout) | Landlord | Per charge type | TBD |

### 1.2 Refundable amount calculation

When a refund is initiated, the system calculates the **refundable amount** by summing only the refundable components, based on the cancellation reason and policy tier:

```
refundable_amount = (base_rent × refund_percentage / 100)
                  + (caution_deposit × caution_refund_percentage / 100)
                  + (legal_fee × legal_refund_percentage / 100)  ← if BD-3 approves refundability
                  + (additional_charges × charge_refund_percentage / 100)

NON-REFUNDABLE (always retained by NetLodge):
  - service_fee_kobo (5.5% of rent)

NOT REFUNDED (student bears):
  - paystack_fee_kobo (actual provider fee)

CONDITIONALLY REVERSED:
  - commission_kobo (reversed only on full reversal / chargeback)
```

### 1.3 Component snapshot on bookings

The `bookings` table must snapshot every component individually so that rate changes after booking don't affect the refund calculation:

| Column | Type | Purpose |
|---|---|---|
| `base_rent_kobo` | bigint | ✅ Exists |
| `caution_deposit_kobo` | bigint | ✅ Exists |
| `service_fee_kobo` | bigint | ✅ Exists |
| `service_fee_rate_pct` | numeric(5,2) | **NEW (migration 0063)** — snapshot of rate |
| `legal_fee_kobo` | bigint default 0 | **NEW (migration 0063)** |
| `legal_fee_rate_pct` | numeric(5,2) | **NEW (migration 0063)** |
| `commission_rate_pct` | numeric(5,2) | **NEW (migration 0063)** — snapshot |
| `additional_charges_kobo` | bigint | ✅ Exists |
| `total_kobo` | bigint | ✅ Exists |
| `paid_kobo` | bigint | ✅ Exists |
| `outstanding_kobo` | bigint | ✅ Exists |

---

## 2. Refund policy tiers

The existing `cancel_booking()` RPC uses `cancellation.full_refund_days` (7) and `cancellation.partial_refund_days` (1) from `platform_settings`. The refund percentage applies to **base rent only** — the service fee is always excluded.

### 2.1 Student cancellation

| Days before check-in | Rent refund % | Caution refund % | Service fee | Legal fee |
|---|---|---|---|---|
| ≥ 7 days | 100% | 100% | ❌ Retained | Per BD-3 |
| 1-6 days | 50% | 100% | ❌ Retained | Per BD-3 |
| < 1 day | 0% | 100% | ❌ Retained | Per BD-3 |

**Note:** Caution deposit is always 100% refundable on cancellation (the student hasn't moved in, so no damage can exist).

### 2.2 Landlord cancellation

| Component | Refund % |
|---|---|
| Base rent | 100% |
| Caution deposit | 100% |
| Service fee | ❌ Retained by NetLodge |
| Legal fee | Per BD-3 |
| Paystack fee | Not refunded (student bears) |

### 2.3 Chargeback

| Component | Treatment |
|---|---|
| Base rent | Reversed (payment.status = 'reversed') |
| Caution deposit | Reversed |
| Service fee | **Retained by NetLodge** — the service fee accounting entry is preserved |
| Legal fee | Reversed |
| Commission | Reversed (status = 'reversed' or 'clawed_back') |
| Paystack fee | Not reversed (Paystack keeps the fee) |

---

## 3. Required refund examples

### Setup (used across all scenarios)

**Booking details:**
- Base rent: ₦500,000 (50,000,000 kobo)
- Service fee: 5.5% of rent = ₦27,500 (2,750,000 kobo)
- 10% allocation: ₦50,000 (5,000,000 kobo) — agent commission (referred first booking)
- Caution deposit: 10% of rent = ₦50,000 (5,000,000 kobo)
- Legal fee: 5% of rent = ₦25,000 (2,500,000 kobo) [illustrative]
- Paystack fee: local card, ₦500,000+₦27,500+₦50,000+₦50,000+₦25,000 = ₦652,500 total → 1.5% + ₦100, capped at ₦2,000 = ₦2,000 (200,000 kobo)
- **Total paid by student: ₦654,500 (65,450,000 kobo)**

**Component breakdown (all kobo):**

| Component | Kobo | Naira | Refundable? |
|---|---|---|---|
| Base rent | 50,000,000 | ₦500,000 | ✅ Yes (by policy tier) |
| Service fee | 2,750,000 | ₦27,500 | ❌ NON-REFUNDABLE |
| Agent commission | 5,000,000 | ₦50,000 | Conditional (chargeback only) |
| Caution deposit | 5,000,000 | ₦50,000 | ✅ Yes (if no damage) |
| Legal fee | 2,500,000 | ₦25,000 | Per BD-3 |
| Paystack fee | 200,000 | ₦2,000 | ❌ Not refunded |
| **Total** | **65,450,000** | **₦654,500** | |

### Scenario 1: Full rent refund (student cancels ≥7 days before check-in)

**Refundable components:**
- Base rent: 100% = ₦500,000 (50,000,000 kobo)
- Caution deposit: 100% = ₦50,000 (5,000,000 kobo)
- Legal fee: **[BD-3 PENDING]** — assuming refundable for this example = ₦25,000 (2,500,000 kobo)

**Non-refundable (retained by NetLodge):**
- Service fee: ₦27,500 (2,750,000 kobo) — ❌ RETAINED

**Not refunded (student bears):**
- Paystack fee: ₦2,000 (200,000 kobo) — student's loss

**Total refund to student:** ₦575,000 (57,500,000 kobo)
**Student's net loss:** ₦29,500 (service fee ₦27,500 + Paystack fee ₦2,000)

**Journal entry (refund):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 3000 Refund Liability | 57,500,000 | |
| 1000 Paystack Clearing | | 57,500,000 |
| **Total** | **57,500,000** | **57,500,000** ✅ |

**Commission reversal (commission was 'earned' but not yet 'paid'):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 4010 Acquisition Fee Revenue | 5,000,000 | |
| 2010 Agent Commission Payable | | 5,000,000 |
| **Total** | **5,000,000** | **5,000,000** ✅ |

**Service fee: NO reversal entry.** The original service fee revenue entry remains untouched:

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| (original, preserved) 1000 Paystack Clearing | | 2,750,000 |
| (original, preserved) 4000 Service Fee Revenue | 2,750,000 | |

### Scenario 2: Partial rent refund (student cancels 1-6 days before check-in)

**Refundable components:**
- Base rent: 50% = ₦250,000 (25,000,000 kobo)
- Caution deposit: 100% = ₦50,000 (5,000,000 kobo)
- Legal fee: **[BD-3 PENDING]** — assuming 50% = ₦12,500 (1,250,000 kobo)

**Non-refundable:**
- Service fee: ₦27,500 (2,750,000 kobo) — ❌ RETAINED

**Not refunded:**
- Paystack fee: ₦2,000 (200,000 kobo)

**Total refund to student:** ₦312,500 (31,250,000 kobo)
**Student's net loss:** ₦342,000 (₦250,000 rent retained + ₦27,500 service fee + ₦12,500 legal fee + ₦2,000 Paystack + ₦50,000 commission reversed doesn't affect student)

**Commission reversal (proportional — 50% of rent refunded → 50% of commission reversed):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 4010 Acquisition Fee Revenue | 2,500,000 | |
| 2010 Agent Commission Payable | | 2,500,000 |
| **Total** | **2,500,000** | **2,500,000** ✅ |

*(Commission reversal proportionality is BD-8 — pending owner decision. If full reversal is decided, the full ₦50,000 would be reversed.)*

### Scenario 3: Cancellation before landlord confirmation

In this scenario, the booking is `pending_payment` or `payment_initiated` — no payment has been confirmed yet.

**No payment was confirmed → no refund needed.** The booking is simply cancelled and the room hold is released.

**Treatment of each component:**
| Component | Treatment |
|---|---|
| Base rent | Not charged (no payment confirmed) |
| Service fee | Not charged |
| Commission | Not created (commission only created on `confirm_payment`) |
| Caution deposit | Not charged |
| Legal fee | Not charged |
| Paystack fee | Not charged (no Paystack transaction) |

**Action:** `cancel_booking()` sets booking status to 'cancelled', releases room hold. No ledger entries, no refund records.

### Scenario 4: Chargeback

Student's bank disputes the charge. Paystack sends `charge.dispute.created` webhook.

**Payment status:** `successful` → `reversed`

**Treatment of each component:**

| Component | Kobo | Treatment |
|---|---|---|
| Base rent | 50,000,000 | Reversed — debited from platform |
| Service fee | 2,750,000 | **RETAINED by NetLodge** — accounting entry preserved |
| Commission | 5,000,000 | Fully reversed (clawed back from agent if already paid) |
| Caution deposit | 5,000,000 | Reversed |
| Legal fee | 2,500,000 | Reversed |
| Paystack fee | 200,000 | Not reversed (Paystack keeps) |

**Amount reversed from platform:** ₦575,000 (57,500,000 kobo) — everything EXCEPT the service fee and Paystack fee.

**Wait — the bank chargeback reverses the FULL Paystack charge (₦654,500).** The platform must absorb the difference:

- Bank claws back: ₦654,500 (65,450,000 kobo)
- NetLodge retains: ₦27,500 (service fee — but bank took it)
- **NetLodge loss: ₦27,500** (service fee that NetLodge economically retained but bank clawed back)

**Journal entries:**

**Chargeback reversal (amount clawed back by bank):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 1000 Paystack Clearing | 65,450,000 | |
| 2000 Landlord Payable | | 50,000,000 (rent reversed) |
| 2020 Caution Deposit Liability | | 5,000,000 (caution reversed) |
| 2030 Legal Fee Payable | | 2,500,000 (legal reversed) |
| 4000 Service Fee Revenue | | 2,750,000 (service fee reversed by bank — **NetLodge loss**) |
| 5000 Payment Processing Expense | | 200,000 (Paystack fee not recovered) |
| 2010 Agent Commission Payable | | 5,000,000 (commission reversed) |
| **Total** | **65,450,000** | **65,450,000** ✅ |

**Note:** The service fee revenue is credited (reduced) here because the bank clawed back the full amount. NetLodge economically loses the service fee in a chargeback. This is different from a cancellation refund where the service fee is retained.

**Payout reversal (if payout was already settled):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 2000 Landlord Payable | 55,000,000 | |
| 1010 Bank Settlement | | 55,000,000 |
| **Total** | **55,000,000** | **55,000,000** ✅ |

### Scenario 5: Refund after landlord payout

The landlord has already received the payout (status = 'settled'). A refund is now initiated.

**Problem:** The money has already been transferred to the landlord's bank account. The platform must either:
1. **Recover from future payouts** (auto-debit the landlord's next payout) — **REQUIRES BD-7 APPROVAL**
2. **Manual recovery** (finance admin contacts landlord, records a manual adjustment)
3. **Landlord sends money back** (off-platform, manual reconciliation)

**Recommended approach (pending BD-7):**
- Do NOT auto-debit without approval.
- Create a `payout_adjustments` record documenting the outstanding liability.
- The finance admin reviews and decides whether to:
  - Offset against the landlord's next payout (manual approval)
  - Request the landlord to return the funds
  - Write off as platform loss

**Journal entry (refund liability created — no cash movement yet):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 2000 Landlord Payable | 57,500,000 | |
| 3000 Refund Liability | | 57,500,000 |
| **Total** | **57,500,000** | **57,500,000** ✅ |

*(This increases the landlord's payable balance — effectively a negative balance that will be netted against the next payout when BD-7 is approved.)*

**Commission reversal (if commission was 'paid'):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 4010 Acquisition Fee Revenue | 5,000,000 | |
| 2010 Agent Commission Payable | | 5,000,000 |
| **Total** | **5,000,000** | **5,000,000** ✅ |

*(If commission was already paid to the agent, this creates a negative balance in the agent's commission payable — to be netted against future commission payouts. This is a clawback.)*

---

## 4. Non-refundable service fee implementation

### 4.1 Booking cost breakdown display

The student must see the non-refundable service fee clearly marked before payment:

```
Booking Cost Breakdown
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Base rent (annual)          ₦500,000.00
Caution deposit (10%)        ₦50,000.00  ← Refundable
Legal fee (5%)               ₦25,000.00  ← [Refundability per policy]
NetLodge service fee (5.5%)  ₦27,500.00  ← NON-REFUNDABLE
Agent commission (10%)       ₦50,000.00  ← Included in total
Paystack fee (est.)           ₦2,000.00  ← Not refunded
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total                        ₦654,500.00

⚠️ The NetLodge service fee (₦27,500.00) is non-refundable.
   If you cancel, this amount will not be refunded.
```

### 4.2 Refund calculation in `cancel_booking()`

The modified `cancel_booking()` must calculate the refund excluding the service fee:

```sql
-- Current (broken): refunds a % of payment.amount_kobo (includes service fee)
v_refund_amount := round(v_payment.amount_kobo * v_refund_percentage / 100.0);

-- Correct: refunds a % of (base_rent + caution + legal_fee) only
v_refundable_base := v_booking.base_rent_kobo
                   + v_booking.caution_deposit_kobo
                   + v_booking.legal_fee_kobo;  -- NEW column
v_refund_amount := round(v_refundable_base * v_refund_percentage / 100.0);
-- service_fee_kobo is NOT included in v_refundable_base
```

### 4.3 Refund display in payment confirmation

The payment confirmation receipt must show:
- Total paid: ₦654,500
- Refundable amount (if cancelled ≥7 days): ₦575,000
- Non-refundable: ₦27,500 (service fee) + ₦2,000 (Paystack fee) = ₦29,500

---

## 5. Refund component tracking schema

To support component-based refunds, a new `refund_components` table tracks how each component is treated in every refund:

```sql
create table public.refund_components (
  id uuid primary key default uuid_generate_v4(),
  refund_id uuid not null references public.refunds(id) on delete restrict,
  component_type text not null check (component_type in (
    'base_rent', 'service_fee', 'agent_commission', 'caution_deposit',
    'legal_fee', 'paystack_fee', 'additional_charge'
  )),
  original_amount_kobo bigint not null,     -- amount originally charged
  refundable_amount_kobo bigint not null,    -- amount eligible for refund
  refunded_amount_kobo bigint not null default 0,  -- actual refund amount
  treatment text not null check (treatment in (
    'refunded', 'retained', 'not_refunded', 'reversed', 'pending'
  )),
  reason text,                               -- why this treatment was applied
  created_at timestamptz not null default now(),
  unique (refund_id, component_type)
);
```

This table is created in migration 0063 and allows full traceability of every component's treatment in every refund.

---

## 6. Accounting entries summary

### 6.1 What gets preserved (never reversed on cancellation)

| Entry | Reason |
|---|---|
| Service fee revenue (4000) | Non-refundable — NetLodge retains |
| Paystack processing expense (5000) | Student bears — not recovered |

### 6.2 What gets reversed on cancellation

| Entry | Condition |
|---|---|
| Landlord payable (2000) — rent portion | Always (proportional to refund %) |
| Caution deposit liability (2020) | Always (100% on cancellation) |
| Legal fee payable (2030) | Per BD-3 |
| Agent commission payable (2010) | Reversed proportional to rent refund (per BD-8) |

### 6.3 What gets reversed on chargeback

| Entry | Condition |
|---|---|
| Everything except Paystack fee | Bank claws back the full amount |
| Service fee revenue (4000) | Reversed by bank — NetLodge loss |
| Paystack processing expense (5000) | NOT reversed — Paystack keeps |
