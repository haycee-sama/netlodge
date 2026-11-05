# NetLodge Phase 2B — Financial Engine and Accounting Foundation Architecture

**Date:** 2026-11-04
**Status:** Architecture proposal — awaiting owner review and business-decision resolution
**Predecessor:** Phase 2A (APPROVED WITH CONDITIONS)
**Scope:** Agent commission engine, one-time fee tracking, double-entry accounting, booking modification, dispute side-effects, payout governance, refund adjustments, system-user identity, audit integrity

---

## 1. Current-state architecture

### 1.1 Architecture diagram (as of Phase 2A)

```
┌─────────────────────────────────────────────────────────────────────┐
│                        STUDENT BROWSER                               │
│  create_booking() → client-side Supabase (RLS-enforced)             │
│  payments/initiate → Paystack checkout                              │
└──────────────┬──────────────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     API ROUTES (Server-side)                         │
│  /api/payments/initiate   → estimatePaystackFeeAtInitiation()       │
│  /api/payments/verify     → confirm_payment() RPC                   │
│  /api/paystack/webhook    → charge.success / charge.failed          │
│                            → refund.processed / refund.failed       │
│                            → transfer.success / transfer.failed     │
│  /api/landlord/bank-details       → createTransferRecipient()      │
│  /api/landlord/bank-details/verify → resolveBankAccount()          │
└──────────────┬──────────────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    POSTGRESQL RPC LAYER                              │
│                                                                      │
│  get_booking_pricing(unit_id)                                        │
│    → reads rentable_units.period_rent_kobo                           │
│    → reads additional_charges (one_time + annual)                   │
│    → reads platform_settings.booking.service_fee_rate               │
│    → returns 8 columns (base_rent, additional, caution,             │
│       service_fee_rate_pct, service_fee, total, period_days,        │
│       rental_period)                                                 │
│    ✗ NO p_student_id param (can't exclude one-time fees)            │
│                                                                      │
│  create_booking(student_id, unit_id, check_in, check_out, period)   │
│    → calls get_booking_pricing(unit_id)                             │
│    → snapshots: base_rent, additional, caution, service_fee, total  │
│    ✗ Does NOT snapshot service_fee_rate_pct                         │
│    ✗ Does NOT check prior student+property bookings                 │
│    ✗ Does NOT populate renewed_from                                 │
│                                                                      │
│  confirm_payment(payment_id, gateway_ref, actor_email)              │
│    → FOR UPDATE on payments + bookings                              │
│    → payments.status = 'successful', confirmed_by_backend = true    │
│    → bookings.paid_kobo += amount, outstanding -= amount            │
│    → ledger_entries INSERT (entry_type='payment', credit_kobo)     │
│    → record_audit('payment.confirmed')                              │
│    ✗ Does NOT create commission or acquisition fee                  │
│                                                                      │
│  [TRIGGER] schedule_payout_after_confirm                            │
│    → fires AFTER UPDATE on payments (status → successful)          │
│    → calls schedule_payout_for_payment(NEW.id)                     │
│                                                                      │
│  schedule_payout_for_payment(payment_id)                             │
│    → reads commission.default_rate from platform_settings            │
│    → computes: gross = payment.amount_kobo                         │
│                commission = round(gross * rate / 100)               │
│                paystack_fee = coalesce(actual_fee_kobo, fee_kobo)   │
│                net = gross - commission - paystack_fee              │
│    → checks bank account is_verified                                │
│    → sets eligibility_flags (missing_bank_account,                 │
│       unverified_bank_account)                                      │
│    → INSERT into payouts                                             │
│    → record_audit('payout.scheduled')                               │
│    ✗ Commission computed on payment.amount_kobo (total), NOT rent  │
│    ✗ Does NOT deduct agent_commission or acquisition_fee            │
│                                                                      │
│  cancel_booking(booking_id, reason)                                  │
│    → computes refund % from cancellation.* settings                 │
│    → creates refunds row + ledger_entries refund debit              │
│    → bookings.status = 'cancelled'                                  │
│    → record_audit('booking_cancelled')                              │
│    ✗ Does NOT reverse commission (none exists to reverse)           │
│                                                                      │
│  process_chargeback(payment_ref, charge_id, reason)                 │
│    → payments.status = 'reversed'                                   │
│    → ledger_entries adjustment debit                                │
│    → reverses payout (if settled: payout_reversal debit;            │
│       if scheduled: status='reversed')                              │
│    → auto-creates dispute case                                      │
│    → record_audit('chargeback_processed')                           │
│    ✗ Uses sentinel UUID for dispute_transitions.actor_id            │
│      (FK violation — no system user profile row exists)             │
│                                                                      │
│  mark_refund_completed_webhook(refund_ref, provider_ref, status)   │
│    → refunds.status = 'completed' or 'failed'                      │
│    → ledger_entries refund debit (ON CONFLICT DO NOTHING)           │
│    → payments.status = 'refunded' (when total refunds ≥ amount)    │
│    → record_audit                                                    │
│                                                                      │
│  mark_payout_transfer_succeeded/failed(payout_ref, ...)             │
│    → payouts.status = 'settled' or 'failed'                        │
│    → record_audit                                                    │
└─────────────────────────────────────────────────────────────────────┘
```

### 1.2 What exists and can be reused

| Component | Status | Reuse? |
|---|---|---|
| `get_booking_pricing(unit_id)` | ✅ Works, returns 8 columns | ✅ Reuse — extend with `p_student_id` param |
| `create_booking()` | ✅ Works, server-side pricing | ✅ Reuse — extend to snapshot rate, check one-time fees |
| `confirm_payment()` | ✅ Atomic, idempotent | ✅ Reuse — extend with commission creation hook |
| `schedule_payout_after_confirm` trigger | ✅ Fires correctly | ✅ Reuse |
| `schedule_payout_for_payment()` | ✅ Reads settings, checks bank verification | ✅ Reuse — modify to separate commission from acquisition fee |
| `record_audit()` | ✅ 13-param SECURITY DEFINER | ✅ Reuse as-is |
| `ledger_entries` table | ✅ Immutable, unique (entry_type, reference) | ✅ Reuse — keep as event log alongside new journal system |
| `platform_settings` + dual-approval | ✅ Working governance | ✅ Reuse |
| Paystack fee calculation | ✅ Correct official pricing | ✅ Reuse as-is |
| Webhook handlers (6 events) | ✅ All handled, idempotent | ✅ Reuse |
| `landlord_bank_accounts` | ✅ Masked, is_verified, RLS | ✅ Reuse |
| `payouts` unique index | ✅ One active per booking | ✅ Reuse |
| `refunds` table | ✅ 7 statuses, 8 reasons | ✅ Reuse — extend with liability split columns |
| `referrals` table | ✅ Unique (agent_id, referred_user_id) | ⚠️ Reuse — fix 3 bugs, add booking_id column |

### 1.3 What is missing

| Component | Impact |
|---|---|
| `agent_commissions` table | No commission tracking — 10% allocation engine impossible |
| `student_property_fees_paid` table | Renewals re-charge caution + legal fees |
| `chart_of_accounts` | No double-entry structure |
| `journal_entries` + `journal_lines` | No balanced journals — ledger is a flat event log |
| `apply_booking_modification` RPC | Approved modifications never applied to booking |
| Two-person payout approval | `dual_approval_threshold_kobo` setting exists but not enforced |
| Refund → payout adjustment | Refunds don't reduce existing payouts |
| Refund liability split | No `landlord_liable_kobo` / `platform_liable_kobo` columns |
| System user profile row | Sentinel UUID causes FK violation in chargeback |
| `referrals.booking_id` column | No deterministic link between referral and booking |
| `referral_code` on correct table | Code queries `profiles`, column is on `agent_profiles` |
| `service_fee_rate_pct` snapshot on bookings | Rate changes retroactively affect unpaid bookings |
| `legal_fee_kobo` / `legal_fee_rate_pct` | Legal fee not modeled as distinct component |
| 9 broken audit inserts (0039/0040/0041) | NDPA/DSAR/account-deletion workflows non-functional |

---

## 2. Proposed schema

### 2.1 New tables

#### `agent_commissions`
```sql
create table public.agent_commissions (
  id uuid primary key default uuid_generate_v4(),
  reference text not null unique,
  booking_id uuid not null references public.bookings(id) on delete restrict,
  agent_id uuid not null references public.profiles(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  -- The qualifying booking that earned this commission
  base_rent_kobo bigint not null,           -- rent only (snapshot from booking)
  commission_rate_pct numeric(5,2) not null, -- snapshot of agent_commission.rate at time of creation
  commission_kobo bigint not null,          -- = round(base_rent * rate / 100)
  beneficiary text not null check (beneficiary in ('agent', 'netlodge')),
  -- 'agent' = referred first booking → 10% to agent
  -- 'netlodge' = non-referred OR different-property → 10% to NetLodge
  reason text not null,                     -- 'first_referral_booking' / 'acquisition_fee_non_referred' / 'acquisition_fee_different_property'
  status text not null default 'earned'
    check (status in ('earned', 'pending_payout', 'paid', 'reversed', 'clawed_back')),
  -- Lifecycle: earned → pending_payout → paid
  --             earned → reversed (cancellation/refund before payout)
  --             paid → clawed_back (chargeback/refund after payout)
  payout_id uuid references public.payouts(id) on delete set null,
  paid_at timestamptz,
  reversed_at timestamptz,
  reversal_reason text,
  reversal_refund_id uuid references public.refunds(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One commission per booking (prevents duplicates)
  unique (booking_id)
);
```

**Key constraints:**
- `unique (booking_id)` — one commission per booking, prevents duplicates
- `commission_kobo = round(base_rent_kobo * commission_rate_pct / 100)` — calculated on rent only
- `beneficiary` determines whether commission goes to agent or NetLodge
- Status lifecycle supports both pre-payout reversal and post-payout clawback

#### `student_property_fees_paid`
```sql
create table public.student_property_fees_paid (
  id uuid primary key default uuid_generate_v4(),
  student_id uuid not null references public.profiles(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  fee_type text not null check (fee_type in ('caution_deposit', 'legal_fee')),
  -- The booking that first charged this fee
  booking_id uuid not null references public.bookings(id) on delete restrict,
  -- Snapshot of the rate and amount at the time of payment
  rate_pct numeric(5,2),                    -- landlord-defined % of rent (nullable if absolute)
  amount_kobo bigint not null,              -- actual amount charged
  rent_base_kobo bigint not null,           -- the rent used to calculate the fee
  -- Status: 'paid' → 'refunded' (if caution is refunded)
  status text not null default 'paid'
    check (status in ('paid', 'refunded', 'partially_refunded')),
  refunded_amount_kobo bigint not null default 0,
  refunded_at timestamptz,
  refund_id uuid references public.refunds(id) on delete set null,
  created_at timestamptz not null default now(),
  -- One record per (student, property, fee_type) — prevents re-charging
  unique (student_id, property_id, fee_type)
);
```

**Key constraints:**
- `unique (student_id, property_id, fee_type)` — one caution record and one legal fee record per student+property pair
- If a student renews at the same property, `get_booking_pricing` checks this table and excludes the fee
- If a student books at a different property, no record exists → fees are charged
- Historical rates are snapshotted — landlord rate changes don't affect existing records

#### `chart_of_accounts`
```sql
create table public.chart_of_accounts (
  id uuid primary key default uuid_generate_v4(),
  code text not null unique,               -- e.g. '1000', '2000', '4000'
  name text not null,                      -- e.g. 'Paystack Clearing', 'Landlord Payable'
  type text not null check (type in ('asset', 'liability', 'revenue', 'expense', 'equity')),
  subtype text,                            -- e.g. 'current_asset', 'current_liability'
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
```

**Proposed chart of accounts:**

| Code | Name | Type | Purpose |
|---|---|---|---|
| 1000 | Paystack Clearing | asset | Funds received from Paystack, pending settlement |
| 1010 | Bank Settlement Account | asset | Funds settled to NetLodge's bank account |
| 2000 | Landlord Payable | liability | Amount owed to landlords (gross minus platform fees) |
| 2010 | Agent Commission Payable | liability | Commissions owed to agents |
| 2020 | Caution Deposit Liability | liability | Refundable caution deposits held |
| 2030 | Legal Fee Payable | liability | Legal fees owed to landlords |
| 3000 | Refund Liability | liability | Estimated refund obligations |
| 4000 | Service Fee Revenue | revenue | NetLodge service fee income (5.5% of rent) |
| 4010 | Acquisition Fee Revenue | revenue | NetLodge acquisition fee income (10% of rent, non-referred/different-property) |
| 4020 | Platform Commission Revenue | revenue | Landlord payout commission (5.5% of payment) |
| 4030 | Payout Fee Revenue | revenue | Landlord payout fee income (TBD) |
| 5000 | Payment Processing Expense | expense | Paystack processing fees paid |
| 5010 | Payout Transfer Expense | expense | Paystack transfer fees for payouts |

#### `journal_entries`
```sql
create table public.journal_entries (
  id uuid primary key default uuid_generate_v4(),
  reference text not null unique,          -- e.g. 'JE-PAY-20261104-ABC123'
  source_type text not null,               -- 'payment', 'refund', 'payout', 'commission', 'chargeback', 'adjustment'
  source_id uuid,                          -- FK to the source entity (payment_id, payout_id, etc.)
  booking_id uuid references public.bookings(id) on delete restrict,
  description text not null,
  status text not null default 'posted'
    check (status in ('draft', 'posted', 'reversed')),
  posted_at timestamptz,
  reversed_by uuid references public.journal_entries(id), -- self-ref for reversal entries
  idempotency_key text not null,           -- prevents duplicate posting
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (idempotency_key)
);
```

#### `journal_lines`
```sql
create table public.journal_lines (
  id uuid primary key default uuid_generate_v4(),
  journal_entry_id uuid not null references public.journal_entries(id) on delete restrict,
  account_id uuid not null references public.chart_of_accounts(id) on delete restrict,
  debit_kobo bigint not null default 0,
  credit_kobo bigint not null default 0,
  description text,
  created_at timestamptz not null default now(),
  -- A line cannot have both debit and credit > 0
  check (debit_kobo = 0 or credit_kobo = 0)
);
```

**Balance enforcement (trigger):**
```sql
create or replace function public.verify_journal_balance()
returns trigger language plpgsql as $$
declare
  v_total_debit bigint;
  v_total_credit bigint;
begin
  select coalesce(sum(debit_kobo), 0), coalesce(sum(credit_kobo), 0)
  into v_total_debit, v_total_credit
  from public.journal_lines
  where journal_entry_id = new.journal_entry_id;
  if v_total_debit <> v_total_credit then
    raise exception 'Journal entry % is unbalanced: debit=%, credit=%',
      new.journal_entry_id, v_total_debit, v_total_credit;
  end if;
  return new;
end;
$$;
-- Trigger fires on INSERT/UPDATE/DELETE of journal_lines
```

#### `system_users`
```sql
create table public.system_users (
  id uuid primary key,                     -- fixed UUID, e.g. '00000000-0000-0000-0000-000000000001'
  email text not null unique,
  display_name text not null,
  role text not null,                      -- 'system', 'cron', 'webhook'
  created_at timestamptz not null default now()
);
-- Seed: system, cron, webhook users
-- These UUIDs are referenced by audit_logs.actor_id and dispute_transitions.actor_id
```

### 2.2 Modifications to existing tables

| Table | Change | Migration |
|---|---|---|
| `bookings` | Add `service_fee_rate_pct numeric(5,2)` — snapshot of rate at booking time | 0063 |
| `bookings` | Add `commission_rate_pct numeric(5,2)` — snapshot of commission rate | 0063 |
| `bookings` | Add `legal_fee_kobo bigint default 0` — distinct from additional_charges | 0063 |
| `bookings` | Add `legal_fee_rate_pct numeric(5,2)` — landlord-defined rate snapshot | 0063 |
| `rentable_units` | Add `legal_fee_rate_pct numeric(5,2)` — landlord-configured | 0063 |
| `rentable_units` | Add `caution_deposit_rate_pct numeric(5,2)` — if caution is rate-based | 0063 |
| `referrals` | Add `booking_id uuid references bookings(id)` — deterministic link | 0063 |
| `refunds` | Add `landlord_liable_kobo bigint default 0` | 0063 |
| `refunds` | Add `platform_liable_kobo bigint default 0` | 0063 |
| `payouts` | Add `commission_rate_pct numeric(5,2)` — snapshot | 0063 |
| `payouts` | Add `approved_by_2 uuid references profiles(id)` — second approver | 0063 |
| `payouts` | Add `approved_at_2 timestamptz` | 0063 |
| `profiles` | Add `referral_code text unique` — fix the lookup bug | 0063 |

### 2.3 ERD (text-based)

```
bookings ──< payments ──< ledger_entries
    │           │              │
    │           │              └── (continues as event log)
    │           │
    │           └──> confirm_payment() ──> [trigger] schedule_payout_for_payment()
    │                                              │
    │                                              ▼
    │                                         payouts ──< journal_lines
    │                                           │
    │                                           └──> approve_payout()
    │                                                (two-person approval)
    │
    ├──< agent_commissions ──> profiles (agent)
    │         │
    │         └── unique(booking_id) — one commission per booking
    │
    ├──< student_property_fees_paid
    │         │
    │         └── unique(student_id, property_id, fee_type)
    │
    ├──< refunds ──< journal_lines
    │         │
    │         └── landlord_liable_kobo + platform_liable_kobo
    │
    ├──< disputes ──< dispute_transitions
    │
    └──< journal_entries ──< journal_lines ──> chart_of_accounts

referrals ──> bookings (new booking_id FK)
    │
    └── unique(agent_id, referred_user_id)
```

---

## 3. Financial lifecycle diagrams

### 3.1 Booking → Payment → Commission → Payout

```
Student creates booking
    │
    ▼
create_booking()
    │ ├── get_booking_pricing(unit_id, student_id) ← NEW: accepts student_id
    │ │    ├── base_rent = rentable_units.period_rent_kobo
    │ │    ├── caution_deposit = COALESCE(unit.caution_deposit_kobo, 0)
    │ │    │    └── check student_property_fees_paid ← NEW
    │ │    │         if (student, property, 'caution_deposit') exists → exclude
    │ │    ├── legal_fee = round(rent * unit.legal_fee_rate_pct / 100) ← NEW
    │ │    │    └── check student_property_fees_paid ← NEW
    │ │    │         if (student, property, 'legal_fee') exists → exclude
    │ │    ├── service_fee = round(rent * platform_settings.service_fee.rate / 100)
    │ │    └── total = rent + caution + legal + service_fee
    │ │
    │ ├── snapshot on bookings row:
    │ │    base_rent_kobo, caution_deposit_kobo, legal_fee_kobo, ← NEW
    │ │    service_fee_kobo, service_fee_rate_pct, ← NEW
    │ │    commission_rate_pct, total_kobo ← NEW snapshot
    │ │
    │ └── record student_property_fees_paid if caution/legal charged ← NEW
    │
    ▼
Student pays via Paystack
    │
    ▼
confirm_payment() RPC
    │ ├── payments.status = 'successful'
    │ ├── bookings.paid_kobo += amount
    │ ├── ledger_entries INSERT (credit 'payment')
    │ ├── [trigger] schedule_payout_for_payment()
    │ │    ├── gross = payment.amount_kobo
    │ │    ├── commission = round(gross * commission.default_rate / 100) ← MODIFY: on rent only
    │ │    ├── paystack_fee = coalesce(actual_fee_kobo, fee_kobo)
    │ │    ├── net = gross - commission - paystack_fee
    │ │    └── INSERT payouts(scheduled)
    │ │
    │ └── NEW: create_commission_for_booking() ← NEW RPC
    │         ├── Check referrals table: is this student referred?
    │         │    └── If yes: is this their first successful booking at this property?
    │         │         ├── YES → agent_commissions(beneficiary='agent', 10% of rent)
    │         │         └── NO (different property) → agent_commissions(beneficiary='netlodge', 10% of rent)
    │         │    └── If not referred → agent_commissions(beneficiary='netlodge', 10% of rent)
    │         │
    │         ├── Check: is this a renewal at the same property?
    │         │    └── YES → NO commission created (rule: same-property renewal = no 10%)
    │         │
    │         └── INSERT agent_commissions (unique on booking_id)
    │
    ▼
Finance admin approves payout
    │
    ▼
approve_payout() ← MODIFIED: two-person approval
    │ ├── Check: approved_by ≠ requester
    │ ├── Check: if amount ≥ dual_approval_threshold → require approved_by_2
    │ ├── Check: bank account is_verified
    │ ├── payouts.status = 'in_flight' (or 'on_hold' if awaiting 2nd approval)
    │ └── IF PAYOUTS_ENABLED: initiateTransfer() → status='transfer_initiated'
    │    (DISABLED — PAYOUTS_ENABLED=false)
    │
    ▼
transfer.success webhook → mark_payout_transfer_succeeded()
    │ ├── payouts.status = 'settled'
    │ └── record_audit
```

### 3.2 Refund lifecycle (with payout adjustment)

```
Refund initiated (cancel_booking or admin)
    │
    ▼
create_refund() or cancel_booking()
    │ ├── refunds row created (status='requested')
    │ ├── Determine liability split ← NEW (requires business decision)
    │ │    ├── landlord_liable_kobo = ? (depends on reason)
    │ │    └── platform_liable_kobo = ? (depends on reason)
    │ └── ledger_entries refund debit
    │
    ▼
review_refund() → Paystack refundTransaction()
    │ ├── refunds.status = 'processing'
    │ └── If PAYOUTS_ENABLED disabled: refund stays in 'processing'
    │      until manual Paystack dashboard action
    │
    ▼
refund.processed webhook → mark_refund_completed_webhook()
    │ ├── refunds.status = 'completed'
    │ ├── ledger_entries refund debit (ON CONFLICT DO NOTHING)
    │ ├── payments.status = 'refunded' (if total ≥ amount)
    │ │
    │ └── NEW: Adjust related payout ← REQUIRES BUSINESS DECISION
    │     ├── If payout is 'scheduled'/'in_flight': reduce gross/net by refund amount
    │     ├── If payout is 'settled': create clawback entry (reversed_payout)
    │     └── If payout is 'reversed': no action needed
    │
    ▼
NEW: Reverse commission (if applicable)
    │ ├── If refund is full → agent_commissions.status = 'reversed'
    │ ├── If refund is partial → proportional commission reversal ← REQUIRES BUSINESS DECISION
    │ └── If commission already paid → status = 'clawed_back'
```

### 3.3 Chargeback lifecycle

```
Paystack chargeback webhook
    │
    ▼
process_chargeback() ← MODIFIED: use system_users instead of sentinel UUID
    │ ├── payments.status = 'reversed'
    │ ├── ledger_entries adjustment debit
    │ ├── Reverse payout (if exists):
    │ │    ├── settled → payouts.status = 'reversed' + payout_reversal ledger debit
    │ │    └── scheduled/in_flight → payouts.status = 'reversed'
    │ ├── Auto-create dispute (status='open')
    │ │    └── dispute_transitions.actor_id = system_users.id (NOT sentinel UUID)
    │ ├── record_audit
    │ │
    │ └── NEW: Reverse commission
    │     ├── agent_commissions.status = 'reversed' (if earned)
    │     └── agent_commissions.status = 'clawed_back' (if paid)
```

---

## 4. RPC and API design

### 4.1 New RPCs

#### `create_commission_for_booking(p_booking_id uuid)`
Called by `confirm_payment()` after payment success. Determines beneficiary and creates `agent_commissions` row.

**Logic:**
1. Load booking + student + property
2. Check `referrals` table: does this student have a referral row?
3. If referred:
   - Check if this is the student's first successful booking at THIS property
   - If YES → `beneficiary='agent'`, `reason='first_referral_booking'`
   - If NO (different property) → `beneficiary='netlodge'`, `reason='acquisition_fee_different_property'`
4. If not referred:
   - `beneficiary='netlodge'`, `reason='acquisition_fee_non_referred'`
5. Check if this is a same-property renewal (student has prior completed booking at same property)
   - If YES → return 'no_commission' (rule: same-property renewal = no 10%)
6. Read `agent_commission.rate` (10%) or `acquisition_fee.rate` (10%) from platform_settings
7. `commission_kobo = round(bookings.base_rent_kobo * rate / 100)` — RENT ONLY
8. INSERT into `agent_commissions` with `unique(booking_id)` — prevents duplicates

#### `reverse_commission(p_booking_id uuid, p_reason text, p_refund_id uuid)`
Called by `cancel_booking()` and `process_chargeback()` when a booking is cancelled or charged back.

**Logic:**
1. Load `agent_commissions` where `booking_id = p_booking_id`
2. If status='earned' → set status='reversed', record reversal
3. If status='paid' → set status='clawed_back', record clawback (requires recovery from future payouts — business decision)
4. If status='reversed' or 'clawed_back' → idempotent return

#### `apply_booking_modification(p_modification_id uuid)`
Called when a landlord approves a booking modification. Applies the date/price change to the booking row.

**Logic:**
1. Load modification request (must be 'approved')
2. FOR UPDATE on booking
3. Snapshot original state (base_rent, total, check_in, check_out)
4. Call `get_booking_pricing(unit_id, student_id)` for new dates
5. Compute `price_difference = new_total - old_total`
6. Update booking: check_in, check_out, total_kobo, outstanding_kobo
7. If price_difference > 0: create top-up payment obligation
8. If price_difference < 0: create partial refund
9. Record audit + booking_status_history

#### `approve_payout_with_dual_approval(p_payout_id uuid)`
Modified `approve_payout` that enforces two-person approval for high-value payouts.

**Logic:**
1. Check caller is finance_admin or super_admin
2. Check caller ≠ existing approved_by (no self-approval)
3. Load `security.dual_approval_threshold_kobo` from settings
4. If payout.net_kobo ≥ threshold:
   - If approved_by is null → set approved_by = caller, status stays 'scheduled' (awaiting 2nd approval)
   - If approved_by is set and approved_by_2 is null → set approved_by_2 = caller, status = 'in_flight'
   - If both set → return 'already_approved'
5. If payout.net_kobo < threshold:
   - Single approval sufficient → set approved_by = caller, status = 'in_flight'
6. Check bank account is_verified
7. Record audit

### 4.2 Modified RPCs

| RPC | Modification |
|---|---|
| `get_booking_pricing(unit_id, student_id)` | Add `p_student_id` param; check `student_property_fees_paid` to exclude already-paid one-time fees |
| `create_booking()` | Snapshot `service_fee_rate_pct`, `commission_rate_pct`, `legal_fee_kobo`; create `student_property_fees_paid` records; populate `renewed_from` for renewals |
| `confirm_payment()` | After payment success, call `create_commission_for_booking()` |
| `schedule_payout_for_payment()` | Compute commission on `bookings.base_rent_kobo` (rent only), not `payment.amount_kobo` (total); separate platform commission from agent commission |
| `cancel_booking()` | Call `reverse_commission()` when booking is cancelled |
| `process_chargeback()` | Call `reverse_commission()`; use `system_users.id` instead of sentinel UUID |

---

## 5. RLS and security design

### 5.1 New table RLS policies

| Table | SELECT | INSERT | UPDATE |
|---|---|---|---|
| `agent_commissions` | Agent sees own; admin sees all | Via RPC only (RLS deny direct) | Via RPC only |
| `student_property_fees_paid` | Student sees own; admin sees all | Via RPC only | Via RPC only |
| `chart_of_accounts` | All authenticated can read | super_admin only | super_admin only |
| `journal_entries` | finance_admin/super_admin only | Via RPC only | Via RPC only (reversal only) |
| `journal_lines` | finance_admin/super_admin only | Via RPC only | Deny all (immutable) |
| `system_users` | All authenticated can read | super_admin only | super_admin only |

### 5.2 Immutability

- `journal_entries` — `prevent_journal_update` + `prevent_journal_delete` triggers (same pattern as `ledger_entries`)
- `journal_lines` — same immutability triggers
- `agent_commissions` — `prevent_commission_delete` trigger (can update status, cannot delete)
- `student_property_fees_paid` — `prevent_fee_paid_delete` trigger

### 5.3 RLS gaps to fix

- `payouts`, `refunds`, `reconciliation_records` — already restricted to finance_admin/super_admin in 0062 ✅
- `agent_commissions` — new table, restrict to agent (own) + finance_admin/super_admin
- `journal_entries` / `journal_lines` — finance_admin/super_admin only

---

## 6. Idempotency strategy

| Operation | Idempotency mechanism |
|---|---|
| Commission creation | `unique(booking_id)` on `agent_commissions` + `ON CONFLICT DO NOTHING` |
| Journal posting | `unique(idempotency_key)` on `journal_entries` + `ON CONFLICT DO NOTHING` |
| Payment confirmation | Existing: `FOR UPDATE` + conditional UPDATE + `ON CONFLICT` on ledger_entries |
| Payout scheduling | Existing: `uq_payouts_one_active_per_booking` partial unique index |
| Refund completion | Existing: `mark_refund_completed_webhook` checks `status='completed'` → returns 'already_completed' |
| Transfer success/failure | Existing: RPCs check terminal status → return 'already_settled'/'already_failed' |
| Commission reversal | Check `status in ('reversed', 'clawed_back')` → idempotent return |
| One-time fee tracking | `unique(student_id, property_id, fee_type)` prevents duplicate records |

---

## 7. Accounting examples with actual kobo calculations

### 7.1 Example: Student pays ₦500,000 for a booking (annual rent)

**Booking breakdown (all in kobo):**
- Base rent: 50,000,000 (₦500,000)
- Caution deposit: 5,000,000 (₦50,000 — 10% of rent, first booking at this property)
- Legal fee: 2,500,000 (₦25,000 — 5% of rent, first booking)
- Service fee: 2,750,000 (₦27,500 — 5.5% of rent)
- **Total: 60,250,000 (₦602,500)**

**Student is referred by Agent A, first booking at this property.**

**Payment succeeds. Paystack fee (local card, >₦2,500): 1.5% + ₦100, capped at ₦2,000 = ₦2,000 = 200,000 kobo**

**Journal entry (payment received):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 1000 Paystack Clearing | 60,250,000 | |
| 2000 Landlord Payable | | 55,000,000 (rent + caution + legal) |
| 2020 Caution Deposit Liability | | 5,000,000 (held for refund) |
| 2030 Legal Fee Payable | | 2,500,000 (owed to landlord) |
| 4000 Service Fee Revenue | | 2,750,000 (NetLodge income) |
| **Total** | **60,250,000** | **60,250,000** ✅ Balanced |

**Commission entry (10% of rent to agent):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 4010 Acquisition Fee Revenue | | 5,000,000 (10% of rent to agent) |
| 2010 Agent Commission Payable | 5,000,000 | |
| **Total** | **5,000,000** | **5,000,000** ✅ Balanced |

*(If non-referred: same entry but 4010 is "Acquisition Fee Revenue — NetLodge" and the payable is to NetLodge, not agent)*

**Paystack fee entry:**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 5000 Payment Processing Expense | 200,000 | |
| 1000 Paystack Clearing | | 200,000 |
| **Total** | **200,000** | **200,000** ✅ Balanced |

**Payout entry (landlord settlement, commission 5.5% on payment):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 2000 Landlord Payable | 55,000,000 | |
| 4020 Platform Commission Revenue | | 3,025,000 (5.5% of 55,000,000) |
| 5000 Payment Processing Expense | | 200,000 (Paystack fee deducted) |
| 1010 Bank Settlement (net payout) | | 51,775,000 |
| **Total** | **55,000,000** | **55,000,000** ✅ Balanced |

### 7.2 Example: Refund of ₦500,000 (full refund, landlord-cancelled)

**Refund journal entry:**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 3000 Refund Liability | 500,000 | |
| 1000 Paystack Clearing | | 500,000 |
| **Total** | **500,000** | **500,000** ✅ |

**Commission reversal (if commission was 'earned' but not yet 'paid'):**

| Account | Debit (kobo) | Credit (kobo) |
|---|---|---|
| 4010 Acquisition Fee Revenue | 50,000 (10% reversed) | |
| 2010 Agent Commission Payable | | 50,000 |
| **Total** | **50,000** | **50,000** ✅ |

---

## 8. Migration sequence

| Migration | Scope | Dependencies |
|---|---|---|
| 0063 | Schema additions: `agent_commissions`, `student_property_fees_paid`, `chart_of_accounts`, `journal_entries`, `journal_lines`, `system_users`; column additions on `bookings`, `rentable_units`, `referrals`, `refunds`, `payouts`; fix `referral_code` on `profiles`; seed `system_users`; seed `chart_of_accounts` | None (new tables only) |
| 0064 | Fix `get_booking_pricing()` — add `p_student_id` param, check `student_property_fees_paid`; snapshot columns on `create_booking()` | 0063 |
| 0065 | New RPC: `create_commission_for_booking()`; modify `confirm_payment()` to call it; modify `schedule_payout_for_payment()` to compute on rent only | 0063, 0064 |
| 0066 | New RPC: `reverse_commission()`; modify `cancel_booking()` and `process_chargeback()` to call it; fix system_users FK in `process_chargeback` | 0065 |
| 0067 | New RPC: `apply_booking_modification()` | 0064 |
| 0068 | Modify `approve_payout()` for two-person approval; add `approved_by_2` logic | 0063 |
| 0069 | Fix 9 broken audit inserts in 0039/0040/0041 (recreate RPCs with `record_audit`) | None |
| 0070 | Journal posting RPCs: `post_journal_entry()`, `reverse_journal_entry()`; migration of existing `ledger_entries` into journal system (non-destructive — keep both) | 0063 |
| 0071 | Fix referral attribution bugs in `auth-service.ts`, `referral/click/route.ts`, `agent/referrals/route.ts` | 0063 |

**Sequence constraints:**
- 0063 must apply first (all schema changes)
- 0064 depends on 0063 (uses new tables)
- 0065 depends on 0063 + 0064 (commission logic needs pricing fix)
- 0066 depends on 0065 (reversal needs commission to exist)
- 0067 depends on 0064 (uses modified `get_booking_pricing`)
- 0068 depends on 0063 (uses new `approved_by_2` column)
- 0069 is independent (audit fixes only)
- 0070 depends on 0063 (uses journal tables)
- 0071 is code-only (no migration), depends on 0063 (`referral_code` column on `profiles`)

---

## 9. Testing strategy

### 9.1 Unit tests (TypeScript)
- Paystack fee calculation (existing 34 tests — keep)
- Commission rate calculation (new: verify 10% of rent only)
- One-time fee exclusion logic (new: verify student+property check)

### 9.2 Database integration tests (against TEST DB)
- Commission creation: referred first booking → agent gets 10%
- Commission creation: non-referred → NetLodge gets 10%
- Commission creation: different-property → NetLodge gets 10%
- Commission creation: same-property renewal → no commission
- Commission duplicate prevention: `unique(booking_id)`
- Commission reversal on cancellation
- Commission reversal on chargeback
- One-time fee: first booking charges caution + legal
- One-time fee: renewal excludes both
- One-time fee: different property charges both again
- Journal balance: every entry has equal debits + credits
- Journal immutability: cannot UPDATE or DELETE
- Two-person approval: high-value payout requires 2 approvals
- Two-person approval: self-approval blocked
- System user: chargeback uses system_users.id (not sentinel UUID)

### 9.3 Concurrency tests
- Two concurrent `confirm_payment` calls for same booking → only one commission created
- Two concurrent `create_commission_for_booking` calls → `unique(booking_id)` prevents duplicate
- Duplicate Paystack webhook → `mark_refund_completed_webhook` returns 'already_completed'
- Concurrent payout approval by two different admins → FOR UPDATE serializes

### 9.4 End-to-end tests (mocked Paystack)
- Full flow: booking → payment → commission → payout → settlement
- Full flow: booking → payment → cancellation → refund → commission reversal
- Full flow: booking → payment → chargeback → payout reversal → commission clawback
- Full flow: booking → modification approval → price adjustment

---

## 10. Dependencies between workstreams

```
Workstream A: Schema Foundation (migration 0063)
    │
    ├── Workstream B: Pricing & One-Time Fees (0064)
    │       │
    │       └── Workstream C: Commission Engine (0065, 0066)
    │               │
    │               └── Workstream D: Journal & Accounting (0070)
    │                       │
    │                       └── Workstream E: Payout Governance (0068)
    │                               │
    │                               └── Workstream F: Refund Adjustments (part of 0066)
    │
    ├── Workstream G: Booking Modifications (0067)
    │
    ├── Workstream H: Audit Integrity (0069)
    │
    └── Workstream I: Referral Fix (0071, code-only)
```

**Critical path:** A → B → C → D → E (schema → pricing → commission → accounting → payout governance)

**Independent:** G (booking modifications), H (audit fixes), I (referral fix) can proceed in parallel with the critical path.

---

## 11. Outstanding business decisions

### BD-1: Landlord payout fee percentage
- **Existing:** No payout fee charged. `payouts.platform_fee_kobo` is the commission only (5.5% of payment).
- **Assumption:** None — the spec says "configurable" but no value was provided.
- **Recommendation:** Add `payout.fee_percentage` platform setting (default 0% initially). Apply in `schedule_payout_for_payment`.
- **Implication:** If >0%, landlord net is further reduced. Must be disclosed to landlords.
- **Decision required:** What percentage? Of rent, gross settlement, or net?

### BD-2: Cancellation and refund allocation
- **Existing:** All refunds debited from the platform. No landlord claw-back. `cancel_booking` refunds a % of `payment.amount_kobo` (which includes rent + caution + legal + service fee).
- **Assumption:** Platform absorbs all refund costs.
- **Recommendation:** Split by reason:
  - `landlord_failed_to_confirm` → 100% landlord liable
  - `policy_violation` → 100% landlord liable
  - `mutual_agreement` → 50/50 split
  - `student_cancelled` → platform keeps fees, refunds rent + caution
- **Implication:** Requires `refunds.landlord_liable_kobo` + `platform_liable_kobo` columns. Requires claw-back mechanism from future landlord payouts.
- **Decision required:** Confirm the split matrix above, or provide a different one.

### BD-3: Legal fee refundability on cancellation
- **Existing:** Legal fee is part of `payment.amount_kobo` and is refunded proportionally with the refund percentage. No separate treatment.
- **Assumption:** Legal fee is refundable like rent.
- **Recommendation:** Legal fee is non-refundable once paid to the landlord (it covers the tenancy agreement preparation). Only rent + caution are refundable.
- **Implication:** `cancel_booking` must exclude `legal_fee_kobo` from the refund base.
- **Decision required:** Is the legal fee refundable? If so, under what conditions?

### BD-4: Student-property fee eligibility reset after cancellation
- **Existing:** Not tracked — `student_property_fees_paid` doesn't exist yet.
- **Assumption:** None.
- **Recommendation:** If a student cancels and gets a full refund (including caution + legal), the `student_property_fees_paid` record is deleted (or marked 'refunded'), so a future booking at the same property re-charges the fees. If the refund is partial (fees not refunded), the record stays 'paid'.
- **Implication:** Determines whether the student pays fees again on rebooking.
- **Decision required:** Does cancellation reset the one-time fee obligation?

### BD-5: Caution deposit custody and refund responsibility
- **Existing:** Caution deposit is part of `payment.amount_kobo` and flows through the payout to the landlord. No escrow.
- **Business rule (confirmed):** "Landlord receives legal fee and caution. Caution is refundable within 48 hours if no damage."
- **Recommendation:** Caution deposit is transferred to landlord upfront as part of gross settlement. Landlord is responsible for refunding within 48 hours of lease end. NetLodge does NOT hold caution in escrow.
- **Implication:** `student_property_fees_paid` tracks caution as 'paid'. When landlord refunds, mark as 'refunded'. If landlord fails to refund, student files a dispute.
- **Decision required:** Confirm landlord holds caution and is responsible for refund. Or should NetLodge hold caution in escrow?

### BD-6: Damage assessment and dispute resolution
- **Existing:** Disputes can be filed but resolution has no financial side-effects.
- **Assumption:** Damage is assessed via the dispute workflow.
- **Recommendation:** Move-out inspection by a delegated manager (optional). If damage is found, landlord files evidence in the dispute. Finance admin resolves: if in favor of landlord, caution is not refunded. If in favor of student, caution must be refunded within 48 hours.
- **Implication:** Dispute resolution must update `student_property_fees_paid.status` for caution.
- **Decision required:** Who determines damage — landlord self-report, manager inspection, or dispute workflow?

### BD-7: Recovery of unpaid caution deposits from future landlord settlements
- **Existing:** Not implemented.
- **Assumption:** None.
- **Recommendation:** If landlord fails to refund caution within 48 hours and dispute is resolved in student's favor, NetLodge auto-debits the landlord's next payout. This requires an approved recovery policy.
- **Implication:** Requires claw-back mechanism in `schedule_payout_for_payment` or a new `payout_adjustments` table.
- **Decision required:** Should NetLodge auto-debit landlord payouts for unpaid caution refunds? Or require manual finance admin action?

### BD-8: Commission treatment after partial refunds
- **Existing:** No commission exists to reverse.
- **Assumption:** None.
- **Recommendation:** Proportional reversal. If 50% of rent is refunded, 50% of commission is reversed.
- **Implication:** `reverse_commission` must accept a `p_reversal_amount_kobo` parameter for partial reversals.
- **Decision required:** Full reversal on any refund, or proportional?

### BD-9: Commission reversal after chargebacks
- **Existing:** No commission to reverse.
- **Assumption:** Full reversal (chargeback is a full reversal of the payment).
- **Recommendation:** Full reversal. If commission was 'earned' → 'reversed'. If commission was 'paid' → 'clawed_back'.
- **Implication:** Clawback requires recovery mechanism from future agent payouts.
- **Decision required:** Confirm full reversal on chargeback.

### BD-10: Agent commission payout eligibility and timing
- **Existing:** No commission payout mechanism.
- **Assumption:** Monthly payout with minimum threshold (mentioned in email template but not implemented).
- **Recommendation:** Monthly payout cycle via the `process-agent-commissions` cron. Minimum threshold configurable via `agent_commission.payout_threshold_kobo` platform setting. Agent must have verified bank account.
- **Implication:** Requires `agent_bank_accounts` table (mirror of `landlord_bank_accounts`) and the cron to be fixed.
- **Decision required:** Confirm monthly cadence and minimum threshold amount.

### BD-11: Two-person approval threshold
- **Existing:** `security.dual_approval_threshold_kobo = 100000000` (₦1,000,000) seeded but not enforced.
- **Assumption:** ₦1,000,000 is the threshold.
- **Recommendation:** Confirm ₦1,000,000. Payouts ≥ this amount require two distinct finance_admin/super_admin approvals.
- **Decision required:** Confirm the threshold amount.

---

## 12. Risks and rollback considerations

| Risk | Severity | Mitigation |
|---|---|---|
| Commission miscalculation (wrong base or rate) | CRITICAL | `unique(booking_id)` prevents duplicates; rate is snapshotted on `agent_commissions`; reconciliation cron compares sum(commissions) vs expected |
| Journal entries unbalanced | CRITICAL | Trigger `verify_journal_balance` raises exception; tested with unit + integration tests |
| `get_booking_pricing` change breaks existing bookings | HIGH | New `p_student_id` param is optional (default null) → existing callers unaffected; existing bookings already have snapshotted totals |
| Referral attribution bugs cause wrong commission beneficiary | HIGH | `agent_commissions.beneficiary` is determined server-side in a SECURITY DEFINER RPC; client cannot influence it; `unique(booking_id)` prevents duplicate |
| System user FK violation in chargeback | HIGH | `system_users` table seeded in migration 0063; sentinel UUID replaced with real system user |
| Journal migration double-counts existing ledger entries | MEDIUM | `ledger_entries` is kept as an event log alongside the new journal system. No data migration — journal entries are created fresh for new transactions only. |
| `PAYOUTS_ENABLED` accidentally enabled | MEDIUM | Env var defaults to false; must be explicitly set in production env |
| Rate changes retroactively affect unpaid bookings | MEDIUM | Rate snapshotted on `bookings.service_fee_rate_pct` and `agent_commissions.commission_rate_pct` starting in 0063 |
| Concurrent commission creation for same booking | LOW | `unique(booking_id)` + `ON CONFLICT DO NOTHING` |

**Rollback strategy:**
- Each migration is idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`)
- New tables can be dropped without affecting existing tables
- Modified RPCs use `DROP FUNCTION IF EXISTS ... CASCADE` + `CREATE OR REPLACE` — can be re-applied
- `ledger_entries` is preserved alongside the new journal system — if journal system fails, the existing event log still works
- Commission table is additive — if commission engine fails, payouts still work (commission is just not tracked)
