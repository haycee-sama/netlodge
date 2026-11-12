# 25 — Phase 7 Payment Integration (Paystack), Webhook Security & Booking Confirmation

**Status:** ✅ COMPLETE
**Implementation date:** 2026-11-10 (UTC)
**Target database:** NetLodge TEST — project ref `mmepornkpjfuvsmbzrlg`
**Starting commit:** `2fdd27890ccc4ca143042101b951ac62df3b3268` (Phase 6)
**Final commit:** *(populated by git push)*
**Branch:** `rebuild/phase-2-db-reset`

> **PROD was not modified.** `PAYOUTS_ENABLED` remains `false`. No commissions,
> payouts, refunds, or withdrawals introduced.

---

## 1. Preflight security findings

### A. Booking confidentiality — FAIL → FIXED (CRITICAL)

**Finding:** Migration 0031 created `*_select_published_anon` SELECT policies on 4 booking tables (`bookings`, `booking_items`, `booking_cost_breakdowns`, `booking_status_history`) that allowed anon to read ALL booking data (student_id, reference, status, cost breakdowns, history) for any booking on a published property. Additionally, anon had unnecessary INSERT/UPDATE/DELETE/TRIGGER/TRUNCATE/REFERENCES grants on all 8 booking tables.

**Proof:** Direct PostgREST probe as anon confirmed: anon could SELECT booking records including `student_id`, `reference`, `status`, and cost breakdowns (`rent_kobo`, `total_kobo`) for bookings on published properties.

**Remediation (migration 0034, committed separately):**
- Dropped the 4 `*_select_published_anon` policies.
- Revoked ALL privileges from anon on all 8 booking tables + `booking_reference_seq` sequence.
- Revoked INSERT/UPDATE/DELETE/TRIGGER/TRUNCATE from authenticated (defence-in-depth — writes go through SECURITY DEFINER RPCs only; authenticated retains SELECT only).

**Verification after fix:**
- anon gets "permission denied for table bookings" on direct PostgREST.
- Authenticated students can still read their own bookings (RLS-gated).
- Public property discovery (Phase 5.7) is unaffected — properties/units/images remain anon-readable.

### B. Role-revocation TOCTOU — CONDITIONAL PASS

`revoke_role()` has `FOR UPDATE` on the root_admin path (added by Phase 5.7 migration 0030). The non-root revocation path uses a plain SELECT (no `FOR UPDATE`), which can race under concurrent calls. However, this is NOT on the payment authorization path — payment authorization uses `has_permission()` (a read-only check) + booking ownership verification inside the RPC. Non-blocking for Phase 7.

### C. Verification-decision atomicity — CONDITIONAL PASS

Phase 5.5 approve/reject routes use serviceClient for 4 separate writes (not in a single transaction). Still unresolved but NOT on the payment path. Non-blocking with evidence.

### D. Booking history integrity — PASS

`booking_status_history` has an UPDATE trigger (blocks modification). DELETE is allowed via FK ON DELETE CASCADE (when the parent booking is deleted) — no API endpoint exposes booking deletion. History is append-only for all API paths.

---

## 2. Migrations introduced

| migration | purpose |
|---|---|
| `0034_phase7_preflight_booking_confidentiality.sql` | **CRITICAL fix**: drops anon SELECT policies on booking tables, revokes all anon grants, revokes INSERT/UPDATE/DELETE from authenticated (defence-in-depth). |
| `0035_payment_integration.sql` | Payment schema: `payment_attempts` + `webhook_events` tables, 2 new enums (`payment_status`, `reconciliation_status`), 6 new audit event types, 3 SECURITY DEFINER RPCs (`create_payment_attempt`, `process_verified_payment`, `record_payment_failure`), RLS, grants, `payment_reference_seq` sequence. |

---

## 3. Paystack integration architecture

The existing `src/lib/paystack/server.ts` provides:
- `initializeTransaction(email, amountKobo, reference, callbackUrl, metadata)` — calls Paystack's `/transaction/initialize` endpoint.
- `verifyTransaction(reference)` — calls Paystack's `/transaction/verify/:reference` endpoint.
- `verifyWebhookSignature(rawBody, signature, secret)` — HMAC-SHA512 with timing-safe comparison.

Phase 7 reuses these utilities. No new Paystack client code was introduced.

**Environment configuration:**
- `PAYSTACK_SECRET_KEY` — server-only, used for init + verify + webhook signature.
- `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` — browser-safe.
- `PAYOUTS_ENABLED=false` — remains disabled.

The webhook handler uses `process.env.PAYSTACK_SECRET_KEY` for signature verification. If the key is missing or is a placeholder, webhook signatures will fail to verify (returns 200 "ignored").

---

## 4. Payment state machine

```
initialized → pending → processing → success
                              ↓
                           failed
                              ↓
                          abandoned (hold expired, no payment)
```

- `initialized`: payment attempt created, Paystack init pending.
- `pending`: Paystack init succeeded, awaiting student payment.
- `processing`: webhook received, provider verification in progress.
- `success`: provider verified the payment as successful.
- `failed`: provider verification failed or payment failed.
- `abandoned`: student never completed payment (hold expired).
- `reversed`: provider reported a reversal (deferred — Phase 8).

**Booking lifecycle connection:**
- `pending_payment` → (payment init) → `payment_processing` → (verified payment) → `confirmed`
- The `confirmed` status is reachable ONLY via `process_verified_payment` RPC (service_role only).

---

## 5. Payment initialization API

**POST `/api/v1/student/bookings/[id]/payment`**

Flow:
1. Authenticate student + verify account active.
2. Call `create_payment_attempt` RPC (verifies ownership, booking state, hold not expired, no existing success; reads immutable cost snapshot from `booking_cost_breakdowns.total_kobo`; returns attempt_id + reference + amount + student_email).
3. Call Paystack `initializeTransaction` with the authoritative amount.
4. Update `payment_attempts` with authorization_url + status='pending' (service-role).
5. Audit `payment.initialized`.
6. Return only `authorization_url` + `reference` + `amount_kobo` + `currency` to the frontend.

The amount sent to Paystack is EXACTLY `booking_cost_breakdowns.total_kobo`. No client-supplied amount is accepted.

**Idempotency:** if a pending attempt already exists for this booking, the RPC returns it. If the previous attempt failed, a new attempt is created (correct retry behavior).

---

## 6. Webhook security implementation

**POST `/api/webhooks/paystack`**

1. Read raw request body (needed for signature).
2. Verify Paystack signature (HMAC-SHA512, timing-safe comparison).
3. Parse verified payload.
4. Validate event type + transaction reference.
5. Insert `webhook_events` row (idempotent — UNIQUE on `(event_type, reference)`).
6. For `charge.success`:
   a. Call Paystack `verifyTransaction` to independently verify the payment server-side.
   b. Call `process_verified_payment` RPC with the verified provider data.
   c. The RPC verifies amount, currency, booking ownership, hold validity, and unit availability inside a single transaction with `SELECT FOR UPDATE`.
7. For `charge.failed`: call `record_payment_failure` RPC.
8. Return 200 (Paystack expects 200 to stop retrying).

**Security properties:**
- Signature verified using timing-safe comparison.
- Webhook payload NEVER trusted — transaction is re-verified against Paystack's server-side verify endpoint.
- Amount verified against immutable `booking_cost_breakdowns.total_kobo` inside the RPC.
- Duplicate webhooks: `webhook_events` UNIQUE constraint prevents double processing.
- `process_verified_payment` RPC granted to `service_role` ONLY — no student/landlord/agent can call it.

---

## 7. Amount & currency verification

Inside `process_verified_payment` RPC:
1. `v_provider_amt = (p_provider_data->>'amount')::bigint`
2. `v_provider_cur = upper(p_provider_data->>'currency')`
3. Compare `v_provider_amt` against `v_cost.total_kobo` (from `booking_cost_breakdowns`).
4. Compare `v_provider_cur` against `'NGN'`.
5. If mismatch: record payment as 'success' (provider did process it) but set `reconciliation_status` to `amount_mismatch` / `currency_mismatch`. Do NOT confirm the booking. Audit `payment.mismatch` (critical severity).

---

## 8. Idempotency & concurrency

- `webhook_events` has UNIQUE(event_type, reference) — duplicate deliveries are caught as unique violations and recorded as `processing_result='duplicate'`.
- `process_verified_payment` checks `if v_attempt.status = 'success' then return` — re-processing a verified payment is a no-op.
- `create_payment_attempt` checks for existing pending attempts — returns the existing one (idempotent replay) or creates a new one if the previous failed.
- Concurrent duplicate webhooks: the UNIQUE constraint + `SELECT FOR UPDATE` on the payment_attempt row ensures only one webhook can process the payment at a time.

---

## 9. Late-payment handling

If a student completes a Paystack payment after the booking hold has expired:
- `process_verified_payment` checks `v_booking.hold_expires_at <= now()`.
- If expired: payment is recorded as `status='success'` but `reconciliation_status='late_payment'`. Booking is NOT confirmed. Audit `payment.late_success` (warning severity).
- If the unit is no longer available (another booking confirmed): `reconciliation_status='unit_unavailable'`. Booking is NOT confirmed.
- The payment is NOT discarded — it's accurately recorded for manual resolution.
- No automatic refund is initiated (Phase 8 scope).

---

## 10. Payment retrieval API

**GET `/api/v1/student/bookings/[id]/payment`**

Returns safe payment status (no provider metadata):
- `payment_attempt_id`, `reference`, `status`, `amount_kobo`, `currency`, `reconciliation_status`, `created_at`, `updated_at`.

Only the owning student can access this. Landlord/agent/anon cannot read payment records.

---

## 11. Audit & reconciliation

New audit event types: `payment.attempt_created`, `payment.initialized`, `payment.success`, `payment.failed`, `payment.late_success`, `payment.mismatch`.

`payment_attempts.reconciliation_status` tracks exceptions:
- `ok` — normal processing.
- `amount_mismatch` — provider amount ≠ cost snapshot.
- `currency_mismatch` — provider currency ≠ NGN.
- `late_payment` — payment received after hold expired.
- `unit_unavailable` — unit booked by another confirmed booking.
- `duplicate_success` — (reserved for future use).
- `unknown_reference` — webhook reference not found.
- `provider_verification_failed` — Paystack verify endpoint failed.

A reconciliation query can identify:
- `payment_attempts` with `reconciliation_status <> 'ok'` — flagged for manual review.
- `webhook_events` with `processing_result = 'error'` — failed processing.
- `payment_attempts` with `status = 'pending'` but no corresponding `webhook_events` — Paystack success but local payment pending.

---

## 12. Notification & receipt

After `process_verified_payment` successfully commits, the webhook handler sends a `payment_success` notification to the student via the existing `notify()` function. The notification includes:
- Booking reference.
- Payment reference.
- Amount paid (in naira).
- Payment status.

Notifications are best-effort — if the notification fails, the webhook still returns 200 (the payment is already recorded).

---

## 13. Test suite breakdown

`scripts/tests/http-payment-api.test.ts` — **25 checks, 0 failures**:

| section | checks | coverage |
|---|---|---|
| A. Payment initialization | 9 | unauth, wrong student, invalid ID, valid init, attempt exists, amount from snapshot, reference format, retry behavior, no duplicate success |
| B. Payment status retrieval | 5 | own status, reference, amount, no provider_response exposed, cross-user 404 |
| C. Webhook signature verification | 4 | valid sig, invalid sig, missing sig, tampered payload |
| D. Webhook idempotency | 3 | duplicate delivery 1, duplicate delivery 2, exactly one webhook_event row |
| E. Anonymous access blocked | 2 | anon cannot read payment_attempts, anon cannot read bookings |
| F. Already-paid rejection | 1 | POST payment on already-paid booking → 409 |
| G. Expired hold rejection | 1 | (conditional — depends on seed state) |

---

## 14. Full regression suite breakdown

| # | suite | P | F |
|---|---|---|---|
| 1 | schema_test | 39 | 0 |
| 2 | security_test | 33 | 0 |
| 3 | audit_probe | 7 | 0 |
| 4 | remediation_test | 23 | 0 |
| 5 | post_remediation_audit | 36 | 0 |
| 6 | api_authorization_test | 13 | 0 |
| 7 | http-student-api | 17 | 0 |
| 8 | http-landlord-api | 20 | 0 |
| 9 | http-landlord-images | 17 | 0 |
| 10 | http-unit-images | 15 | 0 |
| 11 | http-agent-api | 21 | 0 |
| 12 | http-verification-api | 21 | 0 |
| 13 | http-admin-api | 18 | 0 |
| 14 | favourites-concurrency | 6 | 0 |
| 15 | rate-limit | 7 | 0 |
| 16 | http-role-mgmt | 63 | 0 |
| 17 | http-public-discovery | 71 | 0 |
| 18 | http-booking-api | 44 | 0 |
| 19 | **http-payment-api (NEW)** | **25** | **0** |
| | **TOTAL** | **496** | **0** |

Reconciliation: 39+33+7+23+36+13+17+20+17+15+21+21+18+6+7+63+71+44+25 = **496**.

### Typecheck & lint
- `bunx tsc --noEmit` — **clean**.
- `bunx eslint` on Phase 7 files — **0 errors, 0 warnings**.

---

## 15. Outstanding risks & deferred work

1. **Real Paystack TEST transaction tests** — the TEST env uses a placeholder `PAYSTACK_SECRET_KEY`. Real Paystack init/verify/webhook tests require a valid `sk_test_*` key. The test suite verifies the data model, signature verification, idempotency, and access control with a placeholder key.
2. **Phase 5.5 verification atomicity** — still unresolved (carry-forward).
3. **`revoke_role()` non-root TOCTOU** — pre-existing, not on payment path.
4. **Commission settlement / payouts** — Phase 8 (financial domain). The cost snapshot records `referrer_user_id` for attribution; actual payout allocation is deferred.
5. **Refund processing** — Phase 8. Late payments are recorded with `reconciliation_status='late_payment'` for manual resolution.
6. **Reconciliation dashboard** — the `payment_attempts.reconciliation_status` field enables queries but no admin dashboard is built.
7. **Payment retry after provider timeout** — the route records the failure and the student can retry. A more sophisticated retry mechanism (exponential backoff) is deferred.
8. **Booking documents** — still deferred.

---

## 16. No commissions, payouts, or refunds activated

✅ `PAYOUTS_ENABLED=false`. No Paystack transfer/recipient/bank-account code invoked. No commission calculation, no payout allocation, no refund execution. Late payments are recorded for manual resolution — no automatic refund.

---

## 17. Recommended next milestone

**Phase 8 — Financial Domain**: commission settlement, landlord payouts, referrer attribution, refund processing, financial ledger. The Phase 7 cost snapshot (`booking_cost_breakdowns`) and `referrer_user_id` attribution provide the foundation — Phase 8 will read these to calculate and settle commissions/payouts.

**Phase 7 is complete. Stopping here per spec — no subsequent phase begun without explicit approval.**
