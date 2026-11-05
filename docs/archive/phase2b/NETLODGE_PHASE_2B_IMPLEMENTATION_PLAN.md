# NetLodge Phase 2B — Implementation Plan

**Date:** 2026-11-04
**Status:** Planning — awaiting owner review of architecture + business decisions
**Predecessor:** Phase 2A (APPROVED WITH CONDITIONS)
**Architecture doc:** `docs/NETLODGE_PHASE_2B_ARCHITECTURE.md`

---

## 1. What already exists and can be reused

### 1.1 Solid foundations (no changes needed)

| Component | Location | Why it's solid |
|---|---|---|
| `confirm_payment()` RPC | `0006_phase5_payment_integrity.sql:58-265` | Atomic (FOR UPDATE), idempotent (conditional UPDATE + ON CONFLICT), audit-logged |
| `record_audit()` function | `0002_functions_and_triggers.sql:296-332` | 13-param SECURITY DEFINER, correct column names |
| `ledger_entries` table | `0001_schema.sql:591-604` | Immutable (prevent_update/delete triggers), unique (entry_type, reference) |
| Paystack fee calculation | `src/lib/paystack/server.ts:494-585` | Correct official pricing (1.5%+₦100 capped, 3.9%+₦100, flat bank transfer) |
| Webhook handlers (6 events) | `src/app/api/paystack/webhook/route.ts` | All handled, signature verified, idempotent |
| `platform_settings` + dual-approval | `0037_platform_settings_changes.sql` | Governance workflow for high-impact changes |
| `payouts` unique index | `0062:33-35` | One active payout per booking |
| `landlord_bank_accounts` | `0051_backfill_missing_schema.sql:6-20` | Masked, is_verified, RLS, verified_at |
| Migration 0062 (applied) | TEST DB | All 8 RPCs fixed, 3 fee config keys seeded, new columns/enums |

### 1.2 Components that need modification (not replacement)

| Component | What to change | Why |
|---|---|---|
| `get_booking_pricing()` | Add `p_student_id` param; check `student_property_fees_paid` | One-time fee exclusion for renewals |
| `create_booking()` | Snapshot rate columns; create `student_property_fees_paid` records; populate `renewed_from` | Rate immutability + one-time fee tracking |
| `schedule_payout_for_payment()` | Compute commission on `base_rent_kobo` (rent only); separate from acquisition fee | All % fees calculated on rent per business rules |
| `cancel_booking()` | Call `reverse_commission()` | Commission reversal on cancellation |
| `process_chargeback()` | Call `reverse_commission()`; use `system_users.id` instead of sentinel UUID | Commission reversal + FK integrity |
| `approve_payout()` | Two-person approval logic for high-value payouts | Governance requirement |

---

## 2. What is missing

### 2.1 New tables needed

| Table | Purpose | Migration |
|---|---|---|
| `agent_commissions` | Track 10% commission per booking (agent or NetLodge) | 0063 |
| `student_property_fees_paid` | Track one-time caution + legal fees per student+property | 0063 |
| `chart_of_accounts` | Double-entry chart (13 accounts) | 0063 |
| `journal_entries` | Journal headers with idempotency + reversal support | 0063 |
| `journal_lines` | Debit/credit lines with balance enforcement | 0063 |
| `system_users` | Real system user identities (replaces sentinel UUID) | 0063 |

### 2.2 New RPCs needed

| RPC | Purpose | Migration |
|---|---|---|
| `create_commission_for_booking()` | Determine beneficiary + create `agent_commissions` row | 0065 |
| `reverse_commission()` | Reverse/clawback commission on cancellation/chargeback | 0066 |
| `apply_booking_modification()` | Apply approved modification to booking row | 0067 |
| `post_journal_entry()` | Create balanced journal entry (used by all financial RPCs) | 0070 |
| `reverse_journal_entry()` | Create reversal entry (not destructive edit) | 0070 |

### 2.3 Column additions needed

| Table | Columns | Migration |
|---|---|---|
| `bookings` | `service_fee_rate_pct`, `commission_rate_pct`, `legal_fee_kobo`, `legal_fee_rate_pct` | 0063 |
| `rentable_units` | `legal_fee_rate_pct`, `caution_deposit_rate_pct` | 0063 |
| `referrals` | `booking_id` | 0063 |
| `refunds` | `landlord_liable_kobo`, `platform_liable_kobo` | 0063 |
| `payouts` | `commission_rate_pct`, `approved_by_2`, `approved_at_2` | 0063 |
| `profiles` | `referral_code` (fix the lookup bug) | 0063 |

### 2.4 Code fixes needed

| File | Fix | Migration |
|---|---|---|
| `src/lib/supabase/auth-service.ts:140-152` | Fix referral_code lookup (use `agent_profiles` or new `profiles.referral_code`); fix insert column (`referred_user_id`); fix status (`'signed_up'`) | 0071 (code-only) |
| `src/app/api/referral/click/route.ts:24-29` | Fix referral_code lookup | 0071 |
| `src/app/api/agent/referrals/route.ts:32-36` | Fix referral_code lookup | 0071 |
| Migrations 0039, 0040, 0041 | Fix 9 broken audit inserts (use `record_audit`) | 0069 |

---

## 3. What needs modification

(Detailed in §1.2 above — the 6 existing RPCs that need modification)

---

## 4. Proposed implementation order

### Milestone 1: Schema Foundation (migration 0063)
**Scope:** All new tables + all column additions + system_users seed + chart_of_accounts seed
**Dependencies:** None (purely additive)
**Risk:** Low — new tables don't affect existing functionality
**Estimated migrations:** 1 (0063)
**Testing:** Verify tables exist, columns exist, seeds are correct

### Milestone 2: Pricing & One-Time Fee Tracking (migration 0064)
**Scope:** Modify `get_booking_pricing()` to accept `p_student_id`; modify `create_booking()` to snapshot rates + create `student_property_fees_paid` records
**Dependencies:** Milestone 1 (uses new tables/columns)
**Risk:** Medium — modifies existing `get_booking_pricing()` signature. The new param is optional (default null) so existing callers are unaffected.
**Estimated migrations:** 1 (0064)
**Testing:** Verify one-time fees are charged on first booking, excluded on renewal, re-charged at different property

### Milestone 3: Commission Engine (migrations 0065, 0066)
**Scope:** `create_commission_for_booking()` RPC; `reverse_commission()` RPC; modify `confirm_payment()` to call commission creation; modify `cancel_booking()` + `process_chargeback()` to call reversal
**Dependencies:** Milestones 1 + 2
**Risk:** High — touches the payment confirmation flow. Must be thoroughly tested for idempotency.
**Estimated migrations:** 2 (0065, 0066)
**Testing:** All 4 commission scenarios (referred-first, non-referred, different-property, same-property renewal); reversal on cancellation; reversal on chargeback; duplicate prevention

### Milestone 4: Audit Integrity (migration 0069)
**Scope:** Fix 9 broken audit inserts in migrations 0039/0040/0041
**Dependencies:** None (independent)
**Risk:** Low — recreates non-financial RPCs with correct audit calls
**Estimated migrations:** 1 (0069)
**Testing:** Verify NDPA/DSAR/account-deletion RPCs execute without audit errors

### Milestone 5: Referral Attribution Fix (migration 0071, code-only)
**Scope:** Fix referral_code lookup in 3 TypeScript files; fix referral insert column + status in auth-service
**Dependencies:** Milestone 1 (`profiles.referral_code` column added)
**Risk:** Low — code-only, no migration
**Estimated migrations:** 0 (code-only)
**Testing:** Verify referral attribution works end-to-end (register with referral code → referral row created)

### Milestone 6: Booking Modifications (migration 0067)
**Scope:** `apply_booking_modification()` RPC
**Dependencies:** Milestone 2 (uses modified `get_booking_pricing`)
**Risk:** Medium — touches booking financial state
**Estimated migrations:** 1 (0067)
**Testing:** Verify date change, price change, price difference settlement

### Milestone 7: Payout Governance (migration 0068)
**Scope:** Modify `approve_payout()` for two-person approval
**Dependencies:** Milestone 1 (uses `approved_by_2` column)
**Risk:** Medium — modifies payout approval flow
**Estimated migrations:** 1 (0068)
**Testing:** Verify self-approval blocked, dual approval required above threshold, single approval below

### Milestone 8: Journal & Accounting (migration 0070)
**Scope:** `post_journal_entry()` + `reverse_journal_entry()` RPCs; wire journal posting into existing financial RPCs
**Dependencies:** Milestones 1 + 3 (needs commission table for commission journal entries)
**Risk:** High — introduces double-entry accounting alongside existing ledger. Must not double-count.
**Estimated migrations:** 1 (0070)
**Testing:** Every journal balances; immutability enforced; reversal entries work; reconciliation against `ledger_entries`

---

## 5. Unresolved business decisions

(See architecture doc §11 for full detail. Summary below.)

| # | Decision | Blocks which milestone |
|---|---|---|
| BD-1 | Landlord payout fee percentage | Milestone 3 (commission engine — needs to know total deductions) |
| BD-2 | Refund allocation (who bears the cost) | Milestone 8 (journal — needs liability split) |
| BD-3 | Legal fee refundability on cancellation | Milestone 3 (cancel_booking refund base) |
| BD-4 | Fee eligibility reset after cancellation | Milestone 2 (student_property_fees_paid lifecycle) |
| BD-5 | Caution deposit custody (landlord vs escrow) | Milestone 3 (payout computation) |
| BD-6 | Damage assessment process | Milestone 8 (dispute resolution side-effects) |
| BD-7 | Auto-recovery of unpaid caution from future payouts | Milestone 7 (payout governance) |
| BD-8 | Commission treatment after partial refunds | Milestone 3 (reverse_commission logic) |
| BD-9 | Commission reversal after chargebacks | Milestone 3 (already designed — confirm full reversal) |
| BD-10 | Agent commission payout timing + threshold | Milestone 3 (commission payout cron) |
| BD-11 | Two-person approval threshold amount | Milestone 7 (confirm ₦1,000,000) |

**Recommendation:** Resolve BD-3, BD-4, BD-5, BD-9, BD-11 first — these directly block Milestones 2 and 3 which are on the critical path. The remaining decisions can be resolved before Milestones 7-8.

---

## 6. Critical risks

| Risk | Severity | Impact | Mitigation |
|---|---|---|---|
| **Commission calculated on wrong base** | CRITICAL | Wrong commission amounts; agent over/underpaid; financial disputes | All commission calculations use `bookings.base_rent_kobo` (rent only); snapshotted at booking time; unit tests verify the base |
| **Journal entries don't balance** | CRITICAL | Accounting system unreliable; audit failures | Trigger `verify_journal_balance` raises exception on any unbalanced entry; integration tests verify every journal |
| **Referral attribution wrong** | HIGH | Commission goes to wrong beneficiary (agent vs NetLodge) | `agent_commissions.beneficiary` determined server-side in SECURITY DEFINER RPC; client cannot influence; fix referral_code lookup in Milestone 5 |
| **`get_booking_pricing` change breaks existing flows** | HIGH | Booking creation fails for existing students | New `p_student_id` param is optional (default null); existing callers pass no student_id → behavior unchanged; one-time fee exclusion only activates when student_id is provided |
| **Commission duplicate creation** | MEDIUM | Agent paid twice for same booking | `unique(booking_id)` constraint + `ON CONFLICT DO NOTHING` |
| **System user FK violation** | MEDIUM | Chargeback webhook fails | `system_users` table seeded in migration 0063; sentinel UUID replaced |
| **Rate changes retroactively affect unpaid bookings** | MEDIUM | Students see different price after rate change | Rate snapshotted on `bookings.service_fee_rate_pct` starting in 0063; existing unpaid bookings keep their original rate |
| **PAYOUTS_ENABLED accidentally enabled** | LOW | Real money transferred in test | Env var defaults to false; documented as disabled; must be explicitly set |
| **Journal + ledger double-counting** | MEDIUM | Financial reports overstate | `ledger_entries` preserved as event log; journal entries created only for NEW transactions; no data migration; reconciliation cron compares both systems |

---

## 7. Recommended first implementation milestone

### **Milestone 1: Schema Foundation (migration 0063)**

**Why start here:**
1. **Zero risk to existing functionality** — all changes are additive (new tables + new columns with defaults)
2. **Unblocks all subsequent milestones** — every other migration depends on the schema existing
3. **Can be applied independently** — no code changes needed, just the migration
4. **Testable immediately** — verify tables, columns, constraints, seeds via DB queries

**What to build:**
- 6 new tables: `agent_commissions`, `student_property_fees_paid`, `chart_of_accounts`, `journal_entries`, `journal_lines`, `system_users`
- Column additions on `bookings`, `rentable_units`, `referrals`, `refunds`, `payouts`, `profiles`
- Seed `system_users` (system, cron, webhook identities)
- Seed `chart_of_accounts` (13 accounts)
- Add `profiles.referral_code` column (fixes the lookup bug)
- RLS policies on all new tables
- Immutability triggers on `journal_entries`, `journal_lines`, `agent_commissions`

**Prerequisites before applying:**
- Owner confirms the proposed chart of accounts (13 accounts in architecture doc §2.1)
- Owner confirms the `agent_commissions` status lifecycle (earned → pending_payout → paid; earned → reversed; paid → clawed_back)
- Owner confirms the `student_property_fees_paid` unique constraint (one record per student+property+fee_type)

**After Milestone 1, the owner should resolve these business decisions before Milestone 2:**
- BD-3: Legal fee refundability (blocks `cancel_booking` refund base)
- BD-4: Fee eligibility reset after cancellation (blocks `student_property_fees_paid` lifecycle)
- BD-5: Caution deposit custody (blocks payout computation)

---

## 8. Migration summary

| Migration | Milestone | Scope | Dependencies |
|---|---|---|---|
| 0063 | 1 | Schema foundation: 6 new tables, column additions, seeds, RLS, triggers | None |
| 0064 | 2 | Modify `get_booking_pricing` + `create_booking` | 0063 |
| 0065 | 3 | `create_commission_for_booking()` + modify `confirm_payment` | 0063, 0064 |
| 0066 | 3 | `reverse_commission()` + modify `cancel_booking` + `process_chargeback` | 0065 |
| 0067 | 6 | `apply_booking_modification()` | 0064 |
| 0068 | 7 | Modify `approve_payout()` for two-person approval | 0063 |
| 0069 | 4 | Fix 9 broken audit inserts in 0039/0040/0041 | None |
| 0070 | 8 | Journal posting RPCs + wiring | 0063, 0065 |
| 0071 | 5 | Code-only: fix referral attribution in 3 TypeScript files | 0063 |

**Total: 9 migrations (0063-0071) + 1 code-only fix**

---

## 9. Final report

### 1. What already exists and can be reused
- `confirm_payment()` — atomic, idempotent payment confirmation
- `record_audit()` — correct audit logging infrastructure
- `ledger_entries` — immutable event log (keep alongside new journal system)
- `platform_settings` + dual-approval — fee configuration governance
- Paystack fee calculation — correct official pricing
- Webhook handlers — all 6 events handled, idempotent
- `landlord_bank_accounts` — masked, verified, RLS
- `payouts` — unique index, eligibility flags, transfer lifecycle columns
- `refunds` — 7 statuses, 8 reasons, unique reference
- Migration 0062 — applied to TEST DB, all financial RPCs fixed

### 2. What is missing
- `agent_commissions` table — no commission tracking
- `student_property_fees_paid` table — no one-time fee tracking
- `chart_of_accounts` / `journal_entries` / `journal_lines` — no double-entry accounting
- `apply_booking_modification` RPC — approved modifications never applied
- Two-person payout approval — not enforced
- Refund → payout adjustment — refunds don't affect payouts
- Refund liability split — no `landlord_liable_kobo` / `platform_liable_kobo`
- System user identity — sentinel UUID causes FK violation
- `referrals.booking_id` — no deterministic link to booking
- `referral_code` on correct table — code queries wrong table
- Rate snapshot columns on bookings
- `legal_fee_kobo` / `legal_fee_rate_pct` — not modeled
- 9 broken audit inserts in NDPA/DSAR/deletion workflows

### 3. What needs modification
- `get_booking_pricing()` — add `p_student_id` param
- `create_booking()` — snapshot rates, create fee records, populate renewed_from
- `schedule_payout_for_payment()` — compute on rent only, separate commission types
- `cancel_booking()` — call `reverse_commission()`
- `process_chargeback()` — call `reverse_commission()`, use system_users
- `approve_payout()` — two-person approval logic

### 4. Proposed implementation order
1. Milestone 1: Schema Foundation (0063)
2. Milestone 2: Pricing & One-Time Fees (0064)
3. Milestone 3: Commission Engine (0065, 0066)
4. Milestone 4: Audit Integrity (0069) — parallel
5. Milestone 5: Referral Fix (0071) — parallel
6. Milestone 6: Booking Modifications (0067)
7. Milestone 7: Payout Governance (0068)
8. Milestone 8: Journal & Accounting (0070)

### 5. Unresolved business decisions
11 business decisions identified (BD-1 through BD-11). See architecture doc §11 for full detail. The 5 most critical (block Milestones 2-3):
- BD-3: Legal fee refundability
- BD-4: Fee eligibility reset after cancellation
- BD-5: Caution deposit custody
- BD-9: Commission reversal on chargeback
- BD-11: Two-person approval threshold

### 6. Critical risks
- Commission calculated on wrong base (mitigated by snapshot + rent-only calculation)
- Journal entries don't balance (mitigated by trigger + tests)
- Referral attribution wrong (mitigated by server-side beneficiary determination + fix in Milestone 5)
- `get_booking_pricing` change breaks existing flows (mitigated by optional param)
- Journal + ledger double-counting (mitigated by keeping both systems separate — no data migration)

### 7. Recommended first implementation milestone
**Milestone 1: Schema Foundation (migration 0063)** — zero risk, purely additive, unblocks all subsequent work.

---

**IMPORTANT: This is an architecture and planning task. Do not begin Phase 2B implementation until the project owner reviews the architecture and resolves the business decisions that block implementation.**
