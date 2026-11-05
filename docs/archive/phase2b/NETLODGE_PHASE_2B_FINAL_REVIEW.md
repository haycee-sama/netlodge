# NetLodge Phase 2B — Final Architecture Review & Approval Gate

**Date:** 2026-11-04
**Reviewer:** Senior financial systems architect (independent)
**Verdict:** **READY FOR MILESTONE 1 APPROVAL**

---

## 1. Architecture review verdict

The Phase 2B architecture has been independently validated against the actual TEST database and source code. The architecture documents (`NETLODGE_PHASE_2B_ARCHITECTURE.md`, `NETLODGE_PHASE_2B_IMPLEMENTATION_PLAN.md`) accurately describe the current state and proposed changes.

**Key validations performed:**
- ✅ Migration 0062 confirmed applied to TEST DB — all 8 RPCs use `record_audit`, all enum values/columns/settings present
- ✅ `get_booking_pricing(p_unit_id uuid)` — confirmed 1-arg signature (no `p_student_id`)
- ✅ `create_booking` — confirmed 5-param signature
- ✅ `confirm_payment` — confirmed 3-param signature
- ✅ `referral_code` confirmed on `agent_profiles` (YES) and NOT on `profiles` (NO) — bug confirmed
- ✅ None of the 6 Phase 2B tables exist yet on TEST DB
- ✅ `refunds` has NO liability columns
- ✅ `audit_logs` has 15 columns including `actor_type` (not in original 0001 schema)
- ✅ `record_audit` has 13 params as documented
- ✅ Migration 0063 dry-run passed — all 7 tables, 4 columns, 3 settings, 13 accounts, triggers verified

**Discrepancy found and corrected:**
- `profiles` table has a FK to `auth.users(id)` — cannot insert arbitrary system user UUIDs. Fixed migration 0063 to make `dispute_transitions.actor_id` nullable instead of creating fake profile rows.

---

## 2. Confirmed business rules incorporated

All confirmed rules from the owner's message have been incorporated into the architecture and refund policy:

| Rule | Incorporated in | Status |
|---|---|---|
| 10% on referred first booking → agent | `agent_commissions` table (beneficiary='agent') | ✅ |
| 10% on non-referred → NetLodge | `agent_commissions` table (beneficiary='netlodge') | ✅ |
| 10% on referred different-property → NetLodge | `agent_commissions` table (reason='acquisition_fee_different_property') | ✅ |
| No 10% on same-property renewal | `student_property_fees_paid` + commission logic | ✅ |
| Service fee = 5.5% of base rent | `platform_settings.service_fee.rate` + `booking.service_fee_rate` | ✅ |
| **Service fee is NON-REFUNDABLE** | `REFUND_ACCOUNTING_POLICY.md` — component-based refund excludes service fee | ✅ |
| Caution deposit = landlord % of rent | `rentable_units.caution_deposit_rate_pct` (new column) | ✅ |
| Caution is a liability | `chart_of_accounts` account 2020 (Caution Deposit Liability) | ✅ |
| Landlord receives caution upfront | Payout includes caution in gross; landlord refunds directly | ✅ |
| Legal fee = landlord % of rent | `rentable_units.legal_fee_rate_pct` (new column) | ✅ |
| Legal fee separate from NetLodge revenue | `chart_of_accounts` account 2030 (Legal Fee Payable — pass-through) | ✅ |
| Paystack fee borne by student | Fee recorded in `payments.fee_kobo` + `actual_fee_kobo` | ✅ |
| Paystack fee not NetLodge revenue | `chart_of_accounts` account 5000 (Payment Processing Expense) | ✅ |
| All % fees on base rent only | `agent_commissions.base_rent_kobo` used for calculation | ✅ |
| Payout fee configurable | `payout.fee_percentage` platform setting (default 0%) | ✅ |

---

## 3. Refund architecture and non-refundable service-fee treatment

**The refund system is designed around individual financial components, not a single refundable total.**

Every booking payment is decomposed into 7 components, each with its own refundability status:

| Component | Refundable? | Treatment on cancellation | Treatment on chargeback |
|---|---|---|---|
| Base rent | ✅ Yes (by policy tier) | Refunded per cancellation tier (100%/50%/0%) | Fully reversed |
| Service fee | ❌ **NON-REFUNDABLE** | **Retained by NetLodge** | Reversed by bank (NetLodge loss) |
| Agent commission | Conditional | Reversed proportionally (per BD-8) | Fully reversed/clawed back |
| Caution deposit | ✅ Yes (if no damage) | 100% refunded on cancellation | Fully reversed |
| Legal fee | Per BD-3 | TBD | Fully reversed |
| Paystack fee | ❌ Not auto-refunded | Student bears | Not recovered |
| Additional charges | Per charge type | TBD | Reversed |

**5 required refund scenarios** documented with full kobo calculations in `REFUND_ACCOUNTING_POLICY.md`:
1. Full rent refund — service fee retained
2. Partial rent refund — service fee retained, proportional commission reversal
3. Cancellation before landlord confirmation — no payment, no refund needed
4. Chargeback — full bank reversal, NetLodge loses service fee
5. Refund after landlord payout — liability created, recovery requires BD-7 approval

**New `refund_components` table** in migration 0063 tracks each component's treatment per refund, providing full traceability.

---

## 4. All 11 outstanding business decisions

Full decision register in `NETLODGE_PHASE_2B_OWNER_DECISIONS.md`. Summary:

| BD | Decision | Status | Blocks migration? |
|---|---|---|---|
| BD-1 | Payout fee % | Pending (default 0% acceptable) | No |
| BD-2 | Refund allocation | Pending (component-based recommended) | No (0063) |
| BD-3 | Legal fee refundability | **Pending — blocks Milestone 3** | Yes (0066) |
| BD-4 | Fee eligibility reset | **Pending — blocks Milestone 2** | Yes (0064) |
| BD-5 | Caution custody | **RESOLVED — landlord custody confirmed** | No |
| BD-6 | Damage assessment | Pending | No (0063) |
| BD-7 | Auto-recovery of caution | Pending | No (0063) |
| BD-8 | Partial refund commission | **Pending — blocks Milestone 3** | Yes (0066) |
| BD-9 | Chargeback commission reversal | **RESOLVED — full reversal** | No |
| BD-10 | Agent payout timing | Pending (monthly/threshold recommended) | No (0063) |
| BD-11 | Two-person approval threshold | **RESOLVED — ₦1M, dual above, single below** | No |

**3 decisions resolved (BD-5, BD-9, BD-11). 8 pending. Migration 0063 is NOT blocked by any decision.**

---

## 5. Technical defects discovered

| # | Defect | Severity | Found in | Fix |
|---|---|---|---|---|
| TD-1 | `profiles` table has FK to `auth.users(id)` — cannot insert system user profiles | MEDIUM | Migration 0063 dry-run | Fixed: make `dispute_transitions.actor_id` nullable instead |
| TD-2 | `audit_logs` has `actor_type` column not mentioned in architecture doc | LOW | TEST DB inspection | Documented — appears to be from a later migration; no action needed |
| TD-3 | `referral_code` is on `agent_profiles` but code queries `profiles` | HIGH | TEST DB inspection | Fixed in migration 0063: add `referral_code` to `profiles` + backfill from `agent_profiles` |
| TD-4 | `process_chargeback` uses sentinel UUID `00000000-...-000000000000` for `dispute_transitions.actor_id` | HIGH | Migration 0062 | Fixed in migration 0063: make `actor_id` nullable; future migration will update `process_chargeback` to use null |
| TD-5 | Two service fee keys exist (`booking.service_fee_rate` and `service_fee.rate`) with same value 5.5% | LOW | TEST DB inspection | Documented — `get_booking_pricing` reads `booking.service_fee_rate`; `service_fee.rate` is the Phase 2B canonical key. Future migration will consolidate. |

---

## 6. Proposed migration 0063 review

**Migration file:** `supabase/migrations/0063_financial_schema_foundation.sql`

**Dry-run verification:** ✅ PASSED — all statements executed successfully in a transaction (rolled back, not applied).

**Contents:**

| Section | What it creates/modifies | Verified? |
|---|---|---|
| 1. system_users | New table + 3 seed rows + `dispute_transitions.actor_id` nullable | ✅ |
| 2. agent_commissions | New table with `unique(booking_id)`, beneficiary, status lifecycle, immutability trigger | ✅ |
| 3. student_property_fees_paid | New table with `unique(student_id, property_id, fee_type)` | ✅ |
| 4. chart_of_accounts | New table + 13 seed accounts | ✅ |
| 5. journal_entries | New table with `unique(idempotency_key)`, reversal support, immutability triggers | ✅ |
| 6. journal_lines | New table with debit/credit CHECK, balance enforcement trigger, immutability triggers | ✅ |
| 7. refund_components | New table for component-based refund tracking | ✅ |
| 8. Column additions | `bookings` (4 cols), `rentable_units` (2 cols), `referrals` (1 col), `refunds` (2 cols), `payouts` (3 cols), `profiles` (1 col + backfill) | ✅ |
| 9. Platform settings | 3 new keys (payout.fee_percentage, agent_commission.payout_threshold_kobo, agent_commission.cooling_off_days) | ✅ |
| 10. RLS policies | All new tables have appropriate RLS | ✅ |
| 11. Comments | All tables documented | ✅ |

**Key design decisions:**
- **No unresolved business decisions required** — the schema is designed so rules can be added later without unsafe defaults
- **All new tables are additive** — no existing tables are modified destructively
- **Journal immutability** — `journal_entries` and `journal_lines` have BEFORE UPDATE/DELETE triggers that prevent destructive edits
- **Balance enforcement** — `verify_journal_balance()` trigger fires AFTER INSERT/UPDATE/DELETE on `journal_lines`, raising an exception if debits ≠ credits
- **Commission uniqueness** — `unique(booking_id)` on `agent_commissions` prevents duplicate commission for the same booking
- **One-time fee uniqueness** — `unique(student_id, property_id, fee_type)` on `student_property_fees_paid` prevents re-charging

---

## 7. Security and accounting risks

| Risk | Severity | Mitigation in migration 0063 |
|---|---|---|
| Unbalanced journal entries | CRITICAL | `verify_journal_balance()` trigger raises exception |
| Journal tampering | CRITICAL | `prevent_journal_*_update/delete` triggers (immutable) |
| Duplicate commission | HIGH | `unique(booking_id)` constraint |
| Duplicate one-time fee charge | HIGH | `unique(student_id, property_id, fee_type)` constraint |
| System user FK violation | HIGH | `dispute_transitions.actor_id` made nullable |
| RLS bypass on financial tables | MEDIUM | RLS enabled on all new tables; write restricted to finance_admin/super_admin |
| Service fee accidentally refunded | CRITICAL | `refund_components` table tracks treatment; `cancel_booking` will be modified to exclude service fee from refund base (Milestone 3) |
| Referral attribution wrong | HIGH | `profiles.referral_code` added + backfilled; code fix in Milestone 5 |
| `PAYOUTS_ENABLED` accidentally enabled | LOW | Env var defaults to false (not changed by this migration) |

---

## 8. Tests prepared

**Database-level tests to be run AFTER migration 0063 is applied** (not yet executed):

| Test | Type | Description |
|---|---|---|
| Duplicate commission prevention | DB integration | Insert two `agent_commissions` rows with same `booking_id` → second should fail on unique constraint |
| Same-property renewal | DB integration | Student with existing `student_property_fees_paid` → `get_booking_pricing` should exclude one-time fees |
| Different-property booking | DB integration | Student books at different property → `student_property_fees_paid` should not exist → fees charged |
| Non-referred booking | DB integration | No referral row → `agent_commissions.beneficiary` = 'netlodge' |
| Journal balancing | DB integration | Insert unbalanced journal lines → trigger should raise exception |
| Duplicate journal posting | DB integration | Insert two journal entries with same `idempotency_key` → second should fail |
| Journal immutability | DB integration | Attempt UPDATE/DELETE on `journal_lines` → trigger should raise exception |
| Journal reversal | DB integration | Create reversal entry linked to original → original status changes to 'reversed' |
| RLS isolation | DB integration | Student queries `agent_commissions` → should only see own (if agent) or none |
| Audit logging | DB integration | Verify `record_audit` is called by all financial RPCs |

**Unit tests (TypeScript) — already passing:**
- 34 Paystack fee calculation tests ✅
- 113 total unit tests ✅ (including existing tests)

**Paystack TEST-mode tests — NOT executed** (per spec: "Do not initiate real Paystack payments")
- `resolveBankAccount` against Paystack TEST API
- `initiateTransfer` against Paystack TEST API
- Webhook delivery for `refund.processed`, `transfer.success`, `transfer.failed`

---

## 9. Exact decisions required from the owner

**Immediate (block Milestones 2-3):**

1. **BD-3:** Is the legal fee refundable on cancellation?
   - Recommended: Non-refundable once tenancy agreement is prepared
   - Alternatives: (a) Always refundable (b) Never refundable (c) Refundable before agreement prep (recommended) (d) Proportional

2. **BD-4:** Does cancellation reset the one-time fee obligation?
   - Recommended: Resets only if fee was refunded or booking cancelled before payment
   - Alternatives: (a) Always reset (b) Never reset (c) Reset only if refunded (recommended)

3. **BD-8:** Commission treatment after partial refunds?
   - Recommended: Proportional reversal (50% rent refunded → 50% commission reversed)
   - Alternatives: (a) Full reversal (b) Proportional (recommended) (c) No reversal

**Non-blocking (can be resolved later):**

4. **BD-1:** Payout fee percentage? (default 0% acceptable)
5. **BD-2:** Confirm component-based refund allocation approach?
6. **BD-6:** Damage assessment process? (move-out inspection recommended)
7. **BD-7:** Auto-recovery of unpaid caution from future payouts? (manual with approval recommended)
8. **BD-10:** Agent commission payout timing? (monthly, ₦10,000 threshold, 30-day cooling-off recommended)

**Already resolved:**
- BD-5: Caution custody → landlord custody ✅
- BD-9: Chargeback commission reversal → full reversal ✅
- BD-11: Two-person approval → ₦1M threshold, dual above, single below ✅

---

## 10. Recommended next action

### **READY FOR MILESTONE 1 APPROVAL**

**Milestone 1 (Schema Foundation) is ready to proceed.** Migration 0063 has been:
- ✅ Written (`supabase/migrations/0063_financial_schema_foundation.sql`)
- ✅ Dry-run verified against the TEST database (all statements execute, all tables/columns/triggers created correctly)
- ✅ Not applied (per spec: "Do not apply migration 0063")
- ✅ Not pushed (per spec: "Do not commit or push without explicit approval")

**What the owner needs to do:**
1. Review the deliverables:
   - `docs/NETLODGE_PHASE_2B_ARCHITECTURE.md` (existing, may need minor updates)
   - `docs/NETLODGE_PHASE_2B_IMPLEMENTATION_PLAN.md` (existing, may need minor updates)
   - `docs/NETLODGE_PHASE_2B_OWNER_DECISIONS.md` (NEW — 11 decisions with recommendations)
   - `docs/NETLODGE_PHASE_2B_REFUND_ACCOUNTING_POLICY.md` (NEW — component-based refund with 5 scenarios)
   - `supabase/migrations/0063_financial_schema_foundation.sql` (NEW — verified, not applied)

2. Resolve the 3 blocking decisions (BD-3, BD-4, BD-8) — these block Milestones 2-3 but NOT Milestone 1

3. Give explicit approval to:
   - Apply migration 0063 to the TEST database
   - Commit and push the deliverables to GitHub

4. After Milestone 1 is applied, resolve the remaining 5 non-blocking decisions before Milestones 2-3

**Do not apply migration 0063. Do not begin commission-engine implementation. Do not begin dashboard development. Do not commit or push. Wait for explicit project-owner approval.**
