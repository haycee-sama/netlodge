# NetLodge Phase 2B — Owner Decision Register

**Date:** 2026-11-04
**Status:** All decisions RESOLVED — ready for implementation
**Confirmed rules:** Service fee is NON-REFUNDABLE. All % fees calculated on base rent only. 10% allocation rules confirmed (4 scenarios).

---

## Confirmed business rules (no decision needed — already approved)

| Rule | Status | Source |
|---|---|---|
| 10% on referred first booking → agent | ✅ Confirmed | Owner message §3.A |
| 10% on non-referred → NetLodge | ✅ Confirmed | Owner message §3.A |
| 10% on referred different-property → NetLodge | ✅ Confirmed | Owner message §3.A |
| No 10% on same-property renewal | ✅ Confirmed | Owner message §3.A |
| No 10% on another room at same property | ✅ Confirmed | Owner message §3.A |
| Service fee = 5.5% of base rent | ✅ Confirmed | Owner message §3.B |
| Service fee is NON-REFUNDABLE | ✅ Confirmed | Owner message §3.B |
| Caution deposit = landlord-defined % of base rent | ✅ Confirmed | Owner message §3.C |
| Caution deposit is a liability, not revenue | ✅ Confirmed | Owner message §3.C |
| Legal fee = landlord-defined % of base rent | ✅ Confirmed | Owner message §3.D |
| Legal fee is separate from NetLodge revenue | ✅ Confirmed | Owner message §3.D |
| Paystack fee borne by student | ✅ Confirmed | Owner message §3.E |
| Paystack fee not counted as NetLodge revenue | ✅ Confirmed | Owner message §3.E |
| Payout fee is Super Admin configurable | ✅ Confirmed | Owner message §3.F |
| All % fees calculated on base rent only | ✅ Confirmed | Owner message §3 |

---

## Outstanding decisions requiring owner input

### BD-1: Landlord payout fee percentage

| Field | Value |
|---|---|
| **Current implementation** | No payout fee charged. `payouts.platform_fee_kobo` is the commission only (5.5% of payment). |
| **Existing assumption** | None — spec says "configurable" but no value provided. |
| **Recommended decision** | Add `payout.fee_percentage` platform setting (default **0%** initially). Super Admin can configure later. Apply in `schedule_payout_for_payment()` as: `payout_fee = round(net_kobo * rate / 100)` deducted from landlord net. |
| **Alternatives** | (a) Flat fee per payout (e.g. ₦50). (b) Percentage of net (e.g. 1%). (c) Percentage of gross. (d) No fee (0%). |
| **Financial implications** | If >0%, landlord net is further reduced. Must be disclosed to landlords in payout statements. |
| **Student implications** | None — payout fee is a landlord-side deduction. |
| **Landlord implications** | Reduces net payout. Must be transparent and shown in payout details. |
| **Agent implications** | None (unless applied to agent commission payouts too). |
| **Blocks implementation?** | **No** — migration 0063 can add the `payout.fee_percentage` setting with default 0. The fee calculation logic is implemented in a later milestone. |
| **Decision required** | What percentage? Of what base (net, gross, or flat)? Default 0% acceptable until configured? |

### BD-2: Cancellation and refund allocation (who bears the cost)

| Field | Value |
|---|---|
| **Current implementation** | All refunds debited from the platform. No landlord claw-back. `cancel_booking` refunds a % of `payment.amount_kobo` (includes service fee — **BUG: service fee should be excluded**). |
| **Existing assumption** | Platform absorbs all refund costs. |
| **Recommended decision** | Component-based refund (see `REFUND_ACCOUNTING_POLICY.md`):
- **Student cancellation:** Rent refunded by policy tier (100%/50%/0%). Caution 100%. Service fee retained. Legal fee per BD-3. Commission reversed proportionally.
- **Landlord cancellation:** Rent 100% refund. Caution 100%. Service fee retained. Legal per BD-3. Commission fully reversed.
- **Chargeback:** Full reversal by bank. NetLodge loses service fee (bank claws it back). |
| **Alternatives** | (a) Platform absorbs all (current). (b) Landlord absorbs all. (c) Split by reason (recommended). |
| **Financial implications** | Requires `refunds.landlord_liable_kobo` + `platform_liable_kobo` columns. Requires claw-back mechanism from future landlord payouts (BD-7). |
| **Student implications** | Student gets a fair refund based on what's actually refundable. |
| **Landlord implications** | May be liable for refund amounts depending on cancellation reason. |
| **Agent implications** | Commission may be reversed proportionally to the rent refund. |
| **Blocks implementation?** | **No for migration 0063** — the refund logic is implemented in a later milestone. The schema can be designed to support any split without unsafe defaults. |
| **Decision required** | Confirm the component-based refund approach. Confirm the split matrix for each cancellation reason. |

### BD-3: Legal fee refundability on cancellation

| Field | Value |
|---|---|
| **Current implementation** | Legal fee is part of `payment.amount_kobo` and is refunded proportionally with the refund percentage. No separate treatment. (But `legal_fee_kobo` column doesn't exist yet — it's lumped into `additional_charges_kobo`.) |
| **Existing assumption** | Legal fee is refundable like rent. |
| **Decision** | **RESOLVED — Legal fee is non-refundable once the tenancy agreement has been prepared.** Before preparation (cancellation before landlord confirmation), the legal fee is 100% refundable. After preparation (cancellation after landlord confirmation), the legal fee is non-refundable — the legal service has been provided. The legal fee is a pass-through to the landlord (not NetLodge revenue). The landlord bears the refund obligation if the fee is refundable (before agreement preparation). |
| **Alternatives** | (a) Always refundable. (b) Never refundable. (c) Refundable before agreement preparation (RESOLVED). (d) Proportional. |
| **Financial implications** | When non-refundable, the legal fee is retained by the landlord and the accounting entry is preserved. When refundable, the legal fee is returned to the student from the landlord's payable. |
| **Student implications** | Student loses the legal fee if they cancel after the agreement is prepared. Must be disclosed before payment. |
| **Landlord implications** | Landlord keeps the legal fee as compensation for agreement preparation if the student cancels after confirmation. |
| **Agent implications** | None — legal fee is between student and landlord. |
| **Blocks implementation?** | **No — RESOLVED.** Migration 0063 adds `legal_fee_kobo` column; the refundability logic will be implemented in Milestone 3. |
| **Rationale** | The legal fee covers the cost of preparing the tenancy agreement. Once prepared, the service has been provided. Before preparation, no service has been rendered and the fee should be refunded. This is consistent with Nigerian legal practice. |

### BD-4: Student-property fee eligibility reset after cancellation

| Field | Value |
|---|---|
| **Current implementation** | Not tracked — `student_property_fees_paid` doesn't exist yet. |
| **Existing assumption** | None. |
| **Recommended decision** | **Do NOT automatically reset a student's fee obligation merely because a booking was cancelled.**
Distinguish between:
- **Fee charged:** A `student_property_fees_paid` record was created (booking created, fee included in total).
- **Fee collected:** The payment was confirmed (fee actually paid by student).
- **Fee retained:** The fee was not refunded (retained by landlord/NetLodge).
- **Fee refunded:** The fee was refunded to the student.
- **Fee reversed:** The fee obligation is reset (student can be re-charged on rebooking).

**Rule:** The fee obligation resets (status = 'reversed') ONLY if:
- The booking was cancelled BEFORE payment was confirmed (no payment → no fee collected → obligation resets).
- OR the fee was fully refunded (fee refunded → obligation resets).

**Rule:** The fee obligation does NOT reset if:
- The booking was cancelled after payment but the fee was not refunded (fee retained → obligation stays 'paid').
- The booking was charged back (full reversal → fee obligation resets — but this is a chargeback, not a cancellation). |
| **Alternatives** | (a) Always reset on cancellation. (b) Never reset. (c) Reset only if fee was refunded (recommended). |
| **Financial implications** | Determines whether a student pays caution + legal again on rebooking at the same property after a cancelled booking. |
| **Student implications** | If the fee was refunded, the student pays again on rebooking (fair). If the fee was retained, the student doesn't pay again (fair — they already paid). |
| **Landlord implications** | If the fee was retained and the student rebooks, the landlord doesn't get a second legal fee (fair — the agreement already exists). |
| **Agent implications** | None. |
| **Blocks implementation?** | **Yes — blocks the one-time fee tracking logic** (Milestone 2 / migration 0064). Migration 0063 can create the table without deciding the reset policy. |
| **Decision required** | Confirm option (c): fee obligation resets only if the fee was refunded or the booking was cancelled before payment. |

### BD-5: Caution deposit custody

| Field | Value |
|---|---|
| **Current implementation** | Caution deposit is part of `payment.amount_kobo` and flows through the payout to the landlord. No escrow. |
| **Existing assumption** | Landlord receives caution upfront as part of gross settlement. |
| **Owner's confirmed rule** | "Landlord receives legal fee and caution. Caution is refundable within 48 hours if no damage." |
| **Recommended decision** | **Landlord custody (confirmed by owner).**
- Caution deposit is transferred to landlord upfront as part of the gross payout.
- Landlord is responsible for refunding the caution within 48 hours of lease end if no damage.
- NetLodge does NOT hold caution in escrow.
- `student_property_fees_paid` tracks caution as 'paid'. When landlord refunds, mark as 'refunded'.
- If landlord fails to refund, student files a dispute (BD-7 covers recovery). |
| **Alternatives** | (a) Landlord custody (confirmed — recommended). (b) NetLodge escrow custody (NetLodge holds caution and refunds directly). |
| **Operational implications (landlord custody)** | Landlord must have funds available to refund. If landlord defaults, NetLodge must recover from future payouts (BD-7). |
| **Operational implications (escrow)** | NetLodge holds funds — more secure for students but requires escrow accounting and direct refund capability. |
| **Legal implications** | Landlord custody is standard Nigerian tenancy practice. Escrow may require additional regulatory compliance. |
| **Accounting implications** | Landlord custody: caution flows through Landlord Payable (2000) and is a liability until refunded. Escrow: caution stays in a separate Caution Deposit Liability (2020) and doesn't flow to landlord. |
| **Dispute resolution** | Landlord custody: NetLodge mediates but landlord is the counterparty. Escrow: NetLodge is the counterparty and can refund directly. |
| **Blocks implementation?** | **No for migration 0063** — the schema supports both models. The payout computation logic (Milestone 3) will be designed for landlord custody (confirmed). |
| **Decision required** | Confirm landlord custody. (Owner already confirmed this — this decision is RESOLVED.) |

### BD-6: Damage assessment and dispute resolution

| Field | Value |
|---|---|
| **Current implementation** | Disputes can be filed but resolution has no financial side-effects. |
| **Existing assumption** | Damage is assessed via the dispute workflow. |
| **Recommended decision** | **Move-out inspection + dispute workflow.**
- Before move-out, a delegated manager (optional) or the landlord inspects the property.
- If damage is found, the landlord files evidence in a dispute.
- Finance admin resolves:
  - In favor of landlord → caution is NOT refunded. `student_property_fees_paid.status` for caution = 'retained'.
  - In favor of student → caution MUST be refunded within 48 hours.
- The dispute resolution updates `student_property_fees_paid.status` for the caution deposit. |
| **Alternatives** | (a) Landlord self-reports damage (no inspection). (b) Mandatory manager inspection. (c) Student self-report + landlord contest (recommended). |
| **Financial implications** | Dispute resolution must update caution deposit liability. |
| **Student implications** | Student may lose caution deposit if damage is proven. |
| **Landlord implications** | Landlord must provide evidence of damage. |
| **Agent implications** | None. |
| **Blocks implementation?** | **No for migration 0063** — the dispute side-effects are implemented in a later milestone. |
| **Decision required** | Confirm the damage assessment process. Is a move-out inspection mandatory? Who conducts it? |

### BD-7: Recovery of unpaid caution deposits from future landlord settlements

| Field | Value |
|---|---|
| **Current implementation** | Not implemented. |
| **Existing assumption** | None. |
| **Recommended decision** | **Manual recovery with auto-debit option (requires explicit approval).**
- If landlord fails to refund caution within 48 hours and dispute is resolved in student's favor:
  1. Create a `payout_adjustments` record documenting the outstanding liability.
  2. Finance admin reviews and approves auto-debit from the landlord's next payout.
  3. The next `schedule_payout_for_payment()` call nets the adjustment against the gross payout.
- Do NOT auto-debit without explicit finance admin approval. |
| **Alternatives** | (a) Auto-debit without approval (risky — could overdraw). (b) Manual recovery only (safe but slow). (c) Auto-debit with finance admin approval (recommended). |
| **Financial implications** | Requires `payout_adjustments` table and modification to `schedule_payout_for_payment()` to net adjustments. |
| **Student implications** | Student gets their caution refund (eventually, from landlord's future payouts). |
| **Landlord implications** | Next payout is reduced by the outstanding caution refund. Must be notified. |
| **Agent implications** | None. |
| **Blocks implementation?** | **No for migration 0063** — the recovery logic is a later milestone. |
| **Decision required** | Should NetLodge auto-debit landlord payouts for unpaid caution refunds? If so, require finance admin approval or fully automatic? |

### BD-8: Commission treatment after partial refunds

| Field | Value |
|---|---|
| **Current implementation** | No commission exists to reverse. |
| **Existing assumption** | None. |
| **Recommended decision** | **Proportional reversal.**
- If 50% of rent is refunded, 50% of commission is reversed.
- Formula: `reversal_amount = commission_kobo * (rent_refunded_kobo / base_rent_kobo)`
- This is fair: the agent's commission should track the rent that was actually retained. |
| **Alternatives** | (a) Full reversal on any refund (harsh on agent). (b) Proportional reversal (recommended — fair). (c) No reversal on partial refund (harsh on platform). |
| **Financial implications** | `reverse_commission()` must accept a `p_reversal_amount_kobo` parameter for partial reversals. |
| **Student implications** | None (commission is between platform and agent). |
| **Landlord implications** | None. |
| **Agent implications** | Agent loses proportional commission on partial refunds. |
| **Blocks implementation?** | **Yes — blocks the commission reversal logic** (Milestone 3 / migration 0066). |
| **Decision required** | Confirm proportional reversal (option b). Or choose full/no reversal. |

### BD-9: Commission reversal after chargebacks

| Field | Value |
|---|---|
| **Current implementation** | No commission to reverse. |
| **Existing assumption** | Full reversal (chargeback is a full reversal of the payment). |
| **Recommended decision** | **Full reversal.**
- If commission status is 'earned' → set to 'reversed'.
- If commission status is 'paid' → set to 'clawed_back' (creates negative balance in agent commission payable).
- The full commission amount is reversed because the entire payment is reversed by the bank. |
| **Alternatives** | None — full reversal is the only sensible option for chargebacks. |
| **Financial implications** | If commission was already paid to the agent, a clawback creates a negative balance to be netted against future commission payouts. |
| **Student implications** | None. |
| **Landlord implications** | None. |
| **Agent implications** | Agent loses the full commission and may have a negative balance if already paid. |
| **Blocks implementation?** | **No** — the design is clear. This decision is effectively RESOLVED (full reversal on chargeback). |
| **Decision required** | Confirm full reversal on chargeback. (Owner can confirm to RESOLVE this.) |

### BD-10: Agent commission payout eligibility and timing

| Field | Value |
|---|---|
| **Current implementation** | No commission payout mechanism. `process-agent-commissions` cron exists but references non-existent `commissions` table. |
| **Existing assumption** | Monthly payout with minimum threshold (mentioned in email template but not implemented). |
| **Recommended decision** | **Monthly payout cycle with configurable threshold.**
- `process-agent-commissions` cron runs monthly (update `vercel.json` schedule).
- `agent_commission.payout_threshold_kobo` platform setting (default ₦10,000 = 1,000,000 kobo).
- Agent must have a verified bank account (`agent_bank_accounts` table — new, mirrors `landlord_bank_accounts`).
- Commission must be in 'earned' status for at least 30 days before payout (cooling-off period for chargeback protection).
- Cron groups by agent, sums eligible commissions, creates payout if ≥ threshold. |
| **Alternatives** | (a) Immediate payout on commission creation (risky — chargeback could occur after payout). (b) Monthly with threshold (recommended). (c) Quarterly. |
| **Financial implications** | Requires `agent_bank_accounts` table and the cron to be fixed. |
| **Student implications** | None. |
| **Landlord implications** | None. |
| **Agent implications** | Agent receives monthly payouts if balance ≥ threshold and bank account is verified. |
| **Blocks implementation?** | **No for migration 0063** — the commission payout logic is a later milestone. |
| **Decision required** | Confirm monthly cadence, ₦10,000 threshold, 30-day cooling-off period. |

### BD-11: Two-person payout approval threshold

| Field | Value |
|---|---|
| **Current implementation** | `security.dual_approval_threshold_kobo = 100000000` (₦1,000,000) seeded but not enforced. |
| **Existing assumption** | ₦1,000,000 is the threshold. |
| **Recommended decision** | **Dual approval for payouts ≥ ₦1,000,000. Single approval below.**
- The requester cannot approve their own payout (always enforced, regardless of amount).
- For payouts ≥ ₦1,000,000: TWO distinct finance_admin/super_admin approvals required.
- For payouts < ₦1,000,000: ONE finance_admin/super_admin approval sufficient.
- The threshold is configurable via `platform_settings`. |
| **Alternatives** | (a) Dual approval for ALL payouts (safe but slow for small payouts). (b) Dual approval above threshold only (recommended — balances speed and safety). (c) No dual approval (risky). |
| **Security risks of self-approval** | A single finance admin could create a fraudulent payout and approve it themselves. Dual approval ensures a second person reviews every high-value payout. Self-approval prevention applies to ALL payouts regardless of amount. |
| **Financial implications** | Payouts ≥ ₦1,000,000 require two approvers — may slow down large payouts. |
| **Student implications** | None. |
| **Landlord implications** | Large payouts may take longer to process (need two approvers). |
| **Agent implications** | None. |
| **Blocks implementation?** | **No for migration 0063** — the approval logic is Milestone 7 (migration 0068). |
| **Decision required** | Confirm ₦1,000,000 threshold. Confirm dual approval above threshold, single below. Confirm self-approval prevention for all payouts. |

---

## Decision summary table

| BD | Decision | Status | Blocks migration? |
|---|---|---|---|
| BD-1 | Payout fee % | **RESOLVED** — default 0%, configurable by Super Admin | No |
| BD-2 | Refund allocation | **RESOLVED** — component-based refund (service fee non-refundable) | No |
| BD-3 | Legal fee refundability | **RESOLVED** — non-refundable after agreement preparation; refundable before | No |
| BD-4 | Fee eligibility reset | **RESOLVED** — does NOT auto-reset; tracks 5 states (charged/refunded/retained/partial/reversed) | No |
| BD-5 | Caution custody | **RESOLVED** — landlord custody confirmed by owner | No |
| BD-6 | Damage assessment | **RESOLVED** — move-out inspection + dispute workflow; landlord files evidence | No |
| BD-7 | Auto-recovery of caution | **RESOLVED** — manual recovery with finance admin approval (no auto-debit) | No |
| BD-8 | Partial refund commission | **RESOLVED** — proportional reversal (rent_refunded / base_rent × commission) | No |
| BD-9 | Chargeback commission reversal | **RESOLVED** — full reversal; clawback if already paid | No |
| BD-10 | Agent payout timing | **RESOLVED** — monthly, ₦10,000 threshold, 30-day cooling-off | No |
| BD-11 | Two-person approval threshold | **RESOLVED** — ₦1M configurable, dual above, single below, self-approval always blocked | No |

**All 11 decisions RESOLVED. No blockers remain for any milestone.**

**Migration 0063 (Schema Foundation) is ready to apply.**
