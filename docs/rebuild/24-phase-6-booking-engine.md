# 24 — Phase 6 Booking Engine Vertical Slice

**Status:** ✅ COMPLETE
**Implementation date:** 2026-11-10 (UTC)
**Target database:** NetLodge TEST — project ref `mmepornkpjfuvsmbzrlg`
**Starting commit:** `5c5b0a01a4f81e16aad16478f438fbd2703ec4dd` (Phase 5.7)
**Final commit:** *(populated by git push — see §20)*
**Branch:** `rebuild/phase-2-db-reset`

> **PROD was not modified.** `PAYOUTS_ENABLED` remains `false`. No Paystack
> payment collection, commission settlement, payouts, or financial
> administration introduced.

---

## 1. Booking domain model

### 1.1 Tables introduced (migrations 0031 + 0033)

| table | purpose | key constraints |
|---|---|---|
| `bookings` | main booking record | unique `reference`; FK student_id → profiles; FK property_id → properties; CHECK check_in < check_out; CHECK cancellation fields consistent |
| `booking_items` | one unit per booking | UNIQUE(booking_id) — one item per booking; FK unit_id → units; trigger validates unit belongs to property |
| `booking_cost_breakdowns` | immutable financial snapshot | UNIQUE(booking_id); CHECK total = rent + service + finding + legal + caution; CHECK all amounts ≥ 0 |
| `booking_status_history` | append-only transition log | UPDATE trigger blocks modification; DELETE allowed via FK cascade only (no API DELETE) |
| `booking_cancellations` | cancellation details | UNIQUE(booking_id) |
| `booking_checkins` | check-in records | UNIQUE(booking_id) |
| `booking_checkouts` | check-out records | UNIQUE(booking_id) |
| `booking_idempotency_keys` | duplicate-submission prevention | UNIQUE(user_id, key, operation) |
| `booking_reference_seq` | sequence for NL-YYYY-NNNNNN references | used by create_booking RPC |

**Deferred:** `booking_documents` — not required for the initial booking lifecycle. Documented as deferred per §15 of the task spec. A future phase can add private Supabase Storage-backed documents if needed.

### 1.2 Enums introduced

- `booking_status`: `draft, pending_payment, payment_processing, confirmed, checked_in, occupied, checked_out, completed, cancelled, expired`
- `booking_status_source`: `student_api, landlord_api, agent_api, system, rpc`
- `rental_period`: `annual, quarterly, semester, monthly`

### 1.3 Audit event types added

`booking.created`, `booking.cancelled`, `booking.checked_in`, `booking.checked_out`, `hold.created`, `hold.expired`

---

## 2. Booking lifecycle state machine

```
                   ┌─────────────────────────────────────────────────┐
                   │                                                 │
                   │   Phase 7 (payment)                             │
                   │   ↓                                             │
draft → pending_payment ──────→ payment_processing ──→ confirmed ──→ checked_in ──→ occupied ──→ checked_out ──→ completed
          │                                                     ↑                              │
          │                                                     │                              │
          ├─→ cancelled (student, before payment)               │                              │
          ├─→ expired (system worker, hold expired)              │                              │
          │                                                     │                              │
          └─────────────────────────────────────────────────────┘                              │
                                                                                                │
                                                                                  cancelled ←───┘
```

### 2.1 Transition matrix (Phase 6)

| from | to | allowed? | actor | RPC / endpoint |
|---|---|---|---|---|
| (none) | pending_payment | ✅ | student | `create_booking` RPC / `POST /api/v1/student/bookings` |
| pending_payment | cancelled | ✅ | student (own) | `cancel_booking` RPC / `POST /api/v1/student/bookings/[id]/cancel` |
| pending_payment | expired | ✅ | system (worker) | `expire_hold` RPC / Phase 14 worker |
| pending_payment | payment_processing | ❌ Phase 6 | — | Phase 7 only (Paystack init) |
| payment_processing | confirmed | ❌ Phase 6 | — | Phase 7 only (Paystack webhook) |
| confirmed | checked_in | ✅ | landlord | `landlord_check_in` RPC / `POST /api/v1/landlord/bookings/[id]/check-in` |
| checked_in | occupied | ❌ Phase 6 | — | deferred (auto or manual) |
| occupied | checked_out | ✅ | landlord | `landlord_check_out` RPC / `POST /api/v1/landlord/bookings/[id]/check-out` |
| checked_out | completed | ❌ Phase 6 | — | deferred (system auto) |
| any → confirmed via untrusted endpoint | — | ❌ BLOCKED | — | no endpoint exists; Phase 7 payment webhook only |

**Phase 6 cannot transition a booking to `confirmed`.** The booking sits in `pending_payment` until the student cancels, the hold expires, or Phase 7's payment webhook confirms it.

---

## 3. API endpoints implemented

### 3.1 Student booking API

| method & path | purpose | authorization |
|---|---|---|
| `GET /api/v1/student/bookings` | list own bookings (paginated, status filter) | `student.bookings.read_own` |
| `POST /api/v1/student/bookings` | create a booking (atomic, idempotent) | `student.bookings.create` |
| `GET /api/v1/student/bookings/[id]` | fetch own booking detail | `student.bookings.read_own` |
| `POST /api/v1/student/bookings/[id]/cancel` | cancel own unpaid booking | `student.bookings.cancel_own` |

**POST body:** `{ unit_id, property_id, check_in (YYYY-MM-DD), check_out, rental_period }`. Optional header: `Idempotency-Key`.

The student_id is NEVER accepted from the request body — the `create_booking` RPC derives it from `self_profile_id()`.

### 3.2 Landlord booking API

| method & path | purpose | authorization |
|---|---|---|
| `GET /api/v1/landlord/bookings` | list bookings for owned properties | `landlord.bookings.read_managed` |
| `GET /api/v1/landlord/bookings/[id]` | fetch booking detail (owned property only) | `landlord.bookings.read_managed` |
| `POST /api/v1/landlord/bookings/[id]/check-in` | check in a confirmed booking | `landlord.bookings.checkin` |
| `POST /api/v1/landlord/bookings/[id]/check-out` | check out a checked-in/occupied booking | `landlord.bookings.checkout` |

Landlords CANNOT change payment status, booking cost, or cancel student bookings. No PATCH endpoint exists.

### 3.3 Agent booking API (read-only)

| method & path | purpose | authorization |
|---|---|---|
| `GET /api/v1/agent/bookings` | list bookings for assigned properties | `agent.bookings.read_assigned` |
| `GET /api/v1/agent/bookings/[id]` | fetch booking detail (assigned property only) | `agent.bookings.read_assigned` |

No POST/PUT/PATCH/DELETE endpoints exist for agents. Agents cannot cancel, check in, check out, or modify any booking. The agent response OMITS `student_id`, cancellations, checkins, and checkouts.

---

## 4. Availability & concurrency implementation

### 4.1 Double-booking prevention

The `create_booking` RPC uses a transactional strategy:

1. `SELECT * FROM units WHERE id = p_unit_id FOR UPDATE` — locks the unit row for the duration of the transaction.
2. Within the same transaction, count overlapping active bookings:
   ```sql
   SELECT count(*) FROM bookings b
   JOIN booking_items bi ON bi.booking_id = b.id
   WHERE bi.unit_id = p_unit_id
     AND b.status IN ('pending_payment', 'payment_processing', 'confirmed', 'checked_in', 'occupied')
     AND NOT (b.status = 'pending_payment' AND b.hold_expires_at IS NOT NULL AND b.hold_expires_at <= now())
     AND b.check_in_date < p_check_out
     AND b.check_out_date > p_check_in
   ```
3. If count > 0 → raise `'Unit is not available for the requested dates'`.
4. INSERT booking + item + cost + history atomically.

The `FOR UPDATE` lock serializes concurrent `create_booking` calls for the same unit. Different units remain independently bookable (no lock contention).

### 4.2 Hold expiry (lazy + worker)

- Each `pending_payment` booking has a `hold_expires_at` timestamp (default: 30 minutes from creation).
- The availability query **excludes** `pending_payment` rows whose `hold_expires_at <= now()` — so expired holds do NOT block availability, even before the worker runs.
- The `expire_hold(p_booking_id)` RPC transitions an expired hold to `expired` status. It is idempotent (re-running on an already-expired booking is a no-op). Granted to `service_role` only — the Phase 14 worker will call it.

### 4.3 Concurrency test results

5 parallel `POST /api/v1/student/bookings` requests on the same unit with overlapping dates:
- Exactly **1 succeeds** (200).
- The rest return **409 conflict** (or 429 if rate-limited).
- DB has exactly **1 active booking** on that unit.

Different units on the same property remain independently bookable.

---

## 5. Idempotency implementation

- The `POST /api/v1/student/bookings` endpoint accepts an `Idempotency-Key` header.
- The route computes a SHA-256 hash of the request body (`request_hash`).
- The `create_booking` RPC takes `p_idempotency_key` + `p_request_hash`:
  - If a row exists in `booking_idempotency_keys` with the same `(user_id, key, operation='create_booking')`:
    - If `request_hash` matches → return the existing `booking_id` (idempotent replay).
    - If `request_hash` differs → raise `'Idempotency key conflict'` → 409.
  - If no row exists → proceed with booking creation, then INSERT the idempotency record.

**Test results:**
- First request with key → 200 (creates booking).
- Replay with same key + same payload → 200 (returns same `booking_id`).
- Different payload with same key → 409 conflict.

---

## 6. Cost snapshot & fee calculation

### 6.1 Fee rules (Phase 6)

| component | formula | source |
|---|---|---|
| rent | `unit.rent_kobo` | units table |
| service_fee | `round(rent * 0.055)` | 5.5% to NetLodge |
| finding_fee | `round(rent * 0.10)` | 10% (attributable to eligible referrer or NetLodge) |
| legal_fee | `unit.legal_fee_kobo` | landlord-defined |
| caution_fee | `unit.caution_fee_kobo` | landlord-defined |
| total | `rent + service + finding + legal + caution` | sum of above |

Rates are `NUMERIC(5,4)` — `0.0550` and `0.1000` are exact. Rounding uses PostgreSQL `round(numeric)` (round-half-away-from-zero) at the kobo level.

### 6.2 Referral attribution

- The `create_booking` RPC checks if the student has a `referrals` row with `referred_user_id = student_id` AND `status = 'qualified'`.
- If yes → `referrer_user_id` is recorded on the cost snapshot.
- If no → `referrer_user_id` is NULL (finding fee attributable to NetLodge, but Phase 6 does not record this explicitly — no payout is processed).

### 6.3 Immutability

- `booking_cost_breakdowns` has no UPDATE/DELETE policy for authenticated — only the `create_booking` RPC (owned by postgres) can INSERT.
- Changing a unit's rent or fees later does NOT affect existing bookings — the snapshot preserves the values at booking time.
- Verified by test: cost snapshot is unchanged after booking cancellation.

---

## 7. Authorization & RLS findings

### 7.1 RLS policies

All 8 booking tables have RLS enabled. SELECT policies:

| table | authenticated SELECT | anon SELECT |
|---|---|---|
| bookings | own (student_id = self) OR owns_property OR has_active_assignment OR operations.properties.read_all | only bookings on published properties |
| booking_items / cost / history / cancellations / checkins / checkouts | inherit from parent booking visibility | inherit (published properties only) |
| booking_idempotency_keys | own (user_id = self) only | denied |

No INSERT/UPDATE/DELETE policies for authenticated on any booking table — all writes go through the SECURITY DEFINER RPCs (owned by postgres, bypass RLS).

### 7.2 No IDOR

- Student fetches another student's booking → 404 (RLS hides it).
- Landlord fetches booking for non-owned property → 404 (RLS hides it).
- Agent fetches booking for non-assigned property → 404 (RLS hides it).
- No client-controlled status, actor, cost, or payment fields — the RPCs derive the actor from the session and compute costs server-side.

---

## 8. Audit & status-history findings

### 8.1 Audit events

Every successful booking operation writes a trusted audit event via direct INSERT into `audit_logs` (hardcoded action + session-derived actor):

| event | severity | written by |
|---|---|---|
| `booking.created` | info | `create_booking` RPC |
| `hold.created` | info | `create_booking` RPC |
| `booking.cancelled` | warning | `cancel_booking` RPC |
| `booking.checked_in` | info | `landlord_check_in` RPC |
| `booking.checked_out` | info | `landlord_check_out` RPC |
| `hold.expired` | info | `expire_hold` RPC |

### 8.2 Status history

- `booking_status_history` is append-only: an UPDATE trigger blocks modification of existing rows (raises exception).
- DELETE is allowed via FK ON DELETE CASCADE (when the parent booking is deleted) — this enables cleanup without allowing ordinary users to delete history (no DELETE policy for authenticated; only service_role can delete).
- Every state transition records: previous_status, new_status, changed_by (session-derived), reason, source, changed_at.
- Verified by test: history has 1 entry on creation, 2 entries after cancellation.

---

## 9. Hold expiry implementation

- `hold_expires_at` is set to `now() + 30 minutes` on booking creation (configurable via `p_hold_minutes` parameter).
- The availability query excludes expired holds (see §4.1).
- `expire_hold(p_booking_id)` RPC:
  - Locks the booking row (`FOR UPDATE`).
  - If status ≠ `pending_payment` → no-op (idempotent).
  - If `hold_expires_at` is null or in the future → raise.
  - Otherwise: UPDATE status → `expired`, INSERT history, INSERT audit event.
  - Granted to `service_role` only (worker entry point).

### Phase 14 worker contract

The worker should:
1. `SELECT id FROM bookings WHERE status = 'pending_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at <= now()`
2. For each id: call `expire_hold(id)` via service-role client.
3. The RPC is idempotent — re-running on already-expired bookings is safe.
4. The worker should run at a reasonable interval (e.g. every 1-5 minutes).
5. The worker does NOT need to handle `payment_processing` bookings — those are Phase 7's responsibility.

---

## 10. HTTP integration test breakdown

`scripts/tests/http-booking-api.test.ts` — **44 checks, 0 failures**:

| section | checks | coverage |
|---|---|---|
| A. Authentication & authorization | 6 | 401 unauth, 403 cross-role, 200 authorized |
| B. Booking creation | 16 | invalid unit/dates/past, mismatch, valid creation, cost snapshot correctness (rent/service/finding/total), status history, audit events |
| C. Booking retrieval | 5 | own fetch, cross-user 404, landlord fetch, other-landlord 404, agent fetch |
| D. Idempotency | 3 | first request, replay same key, conflict different payload |
| E. Cancellation | 8 | success, DB status/cancelled_by, audit, history, re-cancel, no-reason |
| F. Agent read-only | 2 | agent cancel 404, agent check-in 404 |
| G. Concurrency | 3 | overlapping dates (1 success + 4 conflict), cross-unit independent |
| H. Cost immutability | 1 | cost unchanged after cancellation |
| I. Lifecycle | 1 | landlord cannot check in cancelled booking |

---

## 11. Concurrency test results

5 parallel `POST /api/v1/student/bookings` on the same unit with overlapping dates:
```
concurrent statuses: [ 200, 409, 409, 409, 409 ]
```
- Exactly **1 succeeds** (200).
- **4 return 409 conflict** (unit not available for the requested dates).
- DB has exactly **1 active booking** on that unit.

Different units remain independently bookable (verified with a fresh student on unit2 → 200).

---

## 12. Full regression suite breakdown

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
| 18 | **http-booking-api (NEW)** | **44** | **0** |
| | **TOTAL** | **471** | **0** |

Reconciliation: 39+33+7+23+36+13+17+20+17+15+21+21+18+6+7+63+71+44 = **471**.

Note: the first regression run showed 2 timing-flake failures in `http-role-mgmt` (concurrent revoke TOCTOU — a pre-existing Phase 5.6 issue with `revoke_role()` lacking `FOR UPDATE` on non-root revokes). Re-running the suite produced 63/0. This is not a Phase 6 regression.

### Typecheck & lint

- `bunx tsc --noEmit` — **clean**.
- `bunx eslint` on Phase 6 files — **0 errors, 0 warnings**.

---

## 13. Migrations introduced

| migration | purpose |
|---|---|
| `0031_booking_engine_schema.sql` | 8 booking tables, 3 enums, 6 new audit_event_type values, 7 new permissions, RLS policies, grants, indexes, append-only UPDATE trigger on history |
| `0032_booking_engine_rpcs.sql` | 6 SECURITY DEFINER RPCs: `get_booking_pricing`, `create_booking`, `cancel_booking`, `landlord_check_in`, `landlord_check_out`, `expire_hold`; `booking_reference_seq` sequence |
| `0033_allow_history_cascade_delete.sql` | Drops the DELETE trigger on `booking_status_history` (allows FK ON DELETE CASCADE when bookings are deleted; UPDATE trigger remains for immutability) |

---

## 14. Outstanding risks & deferred work

1. **Phase 5.5 verification decision atomicity** — still unresolved (carry-forward from Phase 5.6/5.7).
2. **`revoke_role()` TOCTOU for non-root revokes** — the Phase 5.6 `revoke_role()` uses `SELECT ... FOR UPDATE` only for root_admin revokes (last-root protection). Non-root revokes use a plain SELECT, which can race under concurrent calls to the same assignment. This caused 2 timing-flake failures in the role-mgmt test on the first regression run. A future fix should add `FOR UPDATE` to the non-root revocation path.
3. **`booking_documents` table** — deferred per §15. Not required for the initial booking lifecycle.
4. **Payment processing** — Phase 7 will introduce Paystack integration. The `pending_payment → payment_processing → confirmed` transitions are NOT reachable in Phase 6.
5. **Commission settlement / payouts** — Phase 8 (financial domain). The cost snapshot records `referrer_user_id` for attribution; actual payout allocation is deferred.
6. **Hold expiry worker** — Phase 14. The `expire_hold` RPC is ready; the worker needs to be built.
7. **`checked_in → occupied` and `checked_out → completed` transitions** — deferred (auto or manual). Phase 6 supports check-in and check-out but does not auto-transition to `occupied` or `completed`.
8. **Public website booking UI** — the room-detail-page booking form still calls the stub `createBooking` / `getBookingPricing` functions in `property-service.ts`. These need to be wired to the new `/api/v1/student/bookings` endpoint. This is a frontend task for a subsequent phase.

---

## 15. No payment/commission/payout processing

✅ `PAYOUTS_ENABLED=false`. No Paystack code touched. No `payment_processing` or `confirmed` transitions reachable. No commission calculation, no payout allocation, no refund processing. The booking sits in `pending_payment` until Phase 7.

---

## 16. How Phase 7 will integrate payments

Phase 7 will:

1. **Add a `POST /api/v1/student/bookings/[id]/initiate-payment` endpoint** that:
   - Verifies the booking belongs to the authenticated student.
   - Verifies the booking is in `pending_payment` status.
   - Calls Paystack to initialize a transaction for the `booking_cost_breakdowns.total_kobo` amount.
   - Transitions the booking to `payment_processing` (via a new `initiate_payment` SECURITY DEFINER RPC that records the Paystack transaction reference).
   - Returns the Paystack authorization URL.

2. **Add a `POST /api/webhooks/paystack` webhook endpoint** that:
   - Verifies the Paystack signature.
   - On successful payment: transitions the booking to `confirmed` (via a `confirm_payment` SECURITY DEFINER RPC that verifies the Paystack transaction and atomically transitions the booking + records the payment + writes audit).
   - On failed payment: transitions the booking back to `pending_payment` (or `cancelled` after retry exhaustion).

3. **The booking lifecycle is NOT bypassed:**
   - The `confirmed` status can ONLY be reached via the `confirm_payment` RPC, which is called ONLY from the Paystack webhook handler.
   - No student, landlord, or agent endpoint can mark a booking as `confirmed`.
   - The cost snapshot is immutable — Phase 7 reads `booking_cost_breakdowns.total_kobo` as the authoritative amount; the student cannot influence the amount paid.

---

## 17. Recommended next milestone

**Phase 7 — Payment Integration (Paystack)**: wire Paystack payment initialization + webhook verification to the booking lifecycle. Introduce `initiate_payment` and `confirm_payment` SECURITY DEFINER RPCs. Transition bookings from `pending_payment → payment_processing → confirmed` only via the trusted webhook path.

**Phase 6 is complete. Stopping here per spec — no subsequent phase begun without explicit approval.**
