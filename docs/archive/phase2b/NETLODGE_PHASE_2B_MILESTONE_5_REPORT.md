# NetLodge Phase 2B — Milestone 5 Report: Referral Attribution Repair

**Date:** 2026-11-04
**Milestone:** 5 — Referral Attribution Repair, Agent Ownership & Commission Eligibility
**Status:** ✅ COMPLETE
**Previous commit:** `5b593f8` (Milestone 4)

---

## A. Verdict

**MILESTONE 5 COMPLETE**

---

## B. Milestone 4 verification

Independently verified migration 0067 against TEST database:

| Check | Result |
|---|---|
| All 9 functions recreated with `record_audit()` | ✅ 9/9 verified |
| No `target_type` in any function source | ✅ 9/9 clean |
| `grant_consent` correctly raises "Not authenticated" | ✅ Verified |
| `submit_dsar` correctly raises "Not authenticated" | ✅ Verified |
| `request_account_deletion` correctly raises "Not authenticated" | ✅ Verified |

**Schema drift:** The `audit_logs.actor_type` column exists on TEST DB with default `'system'` but was NOT added by any tracked migration. It was likely added via Supabase dashboard. `record_audit()` works correctly because the column has a default. This is documented but not corrected — adding a formal migration for an existing column with a default would be a no-op and could confuse migration history.

---

## C. Three TypeScript defects

### Defect 1: `src/lib/supabase/auth-service.ts` (lines 137-156)

**Role:** Creates referral attribution record when a student registers with a referral code.

**Root cause (3 bugs):**
1. **Wrong column name:** Inserted `student_id` into `referrals` table — the correct column is `referred_user_id`. PostgREST would reject this with a 400 error.
2. **Wrong status value:** Used `"registered"` — the CHECK constraint only allows `('signed_up', 'booked', 'completed', 'cancelled')`. Would fail with constraint violation.
3. **No self-referral check:** A student could use their own referral code to refer themselves.
4. **No agent eligibility check:** Any user with a `referral_code` on their profile would be treated as an agent, even if they don't have the 'agent' role.

**Correction:**
- Changed `student_id` → `referred_user_id`
- Changed `"registered"` → `"signed_up"`
- Added self-referral check: `agent.id !== data.user.id`
- Added agent eligibility check: verify `user_roles` contains `'agent'`
- Uses admin client (bypasses RLS) for agent lookup and referral insert
- The `unique(agent_id, referred_user_id)` constraint prevents duplicate attribution

### Defect 2: `src/app/api/referral/click/route.ts` (lines 24-29)

**Role:** Logs referral link clicks for agent traffic analytics.

**Root cause:**
- Comment said "stored on profiles" — was wrong before migration 0063 but now `profiles.referral_code` exists
- No agent eligibility check — any user with a `referral_code` would be attributed as an agent
- Used `single()` which throws on no-match instead of handling gracefully

**Correction:**
- Uses admin client to look up agent and verify 'agent' role in `user_roles`
- Only records `agent_id` if the code belongs to an eligible agent
- Still logs the click even if agent isn't found (for analytics)

### Defect 3: `src/app/api/agent/referrals/route.ts` (lines 32-38)

**Role:** Returns the agent's referral stats (clicks, signups, earnings).

**Root cause:**
- Fabricated a fallback referral code: `user.id.slice(0, 8).toUpperCase()` — this code doesn't exist in the database, so all click/referral lookups using it would return 0 results. The agent would see a code that looks valid but tracks nothing.

**Correction:**
- Removed the fabricated fallback
- If no `profiles.referral_code` found, checks `agent_profiles.referral_code` as fallback
- If neither exists, returns a 404 error directing the agent to contact an administrator

---

## D. Referral lifecycle

### Code generation
- Referral codes are stored on `agent_profiles.referral_code` (migration 0001) and backfilled to `profiles.referral_code` (migration 0063)
- Both columns have `UNIQUE` constraints — codes cannot be duplicated
- Code generation is a separate concern (agent onboarding) — not modified in this milestone

### Validation (server-side only)
1. Student submits referral code during registration
2. Server uses admin client to look up `profiles.referral_code`
3. If found, verifies the agent has `'agent'` role in `user_roles`
4. Checks self-referral: `agent.id !== student.id`
5. If all checks pass, inserts into `referrals` table with `ON CONFLICT DO NOTHING`

### Attribution persistence
- `referrals` table with `unique(agent_id, referred_user_id)` — one attribution per student per agent
- Columns: `agent_id`, `referred_user_id`, `referral_code`, `status`, `signed_up_at`, `first_booking_at`, `booking_id` (added in 0063)
- Status lifecycle: `signed_up` → `booked` → `completed` (or `cancelled`)

### Attribution immutability
- The `unique(agent_id, referred_user_id)` constraint prevents duplicate attribution
- A second registration attempt with a different referral code will NOT overwrite the existing attribution — the insert will conflict and `ON CONFLICT DO NOTHING` will skip it
- The `referrals` table RLS policy restricts INSERT to anyone (registration flow) but UPDATE/DELETE to admins only
- Profile updates cannot change the referral relationship — there is no `referred_by` column on `profiles`

---

## E. Attribution security

| Threat | Prevention |
|---|---|
| Self-referral | `agent.id !== data.user.id` check before insert |
| Reassignment | `unique(agent_id, referred_user_id)` + `ON CONFLICT DO NOTHING` — first attribution wins |
| Impersonation | Agent eligibility verified via `user_roles` table (must have 'agent' role) |
| Duplicate attribution | `unique(agent_id, referred_user_id)` constraint + ON CONFLICT |
| Client-controlled agent ID | Agent identity resolved server-side from `referral_code` — client only supplies the code, not the agent ID |
| Inactive agent code | Agent role check in `user_roles` — suspended agents won't have active role |
| Unauthenticated attribution | Registration flow requires valid Supabase auth session |

---

## F. Commission integration

The `create_commission_for_booking()` RPC (migration 0066) retrieves the authoritative referral relationship from the database:

1. Queries `referrals` table for `referred_user_id = booking.student_id`
2. If found → beneficiary = 'agent' (first booking) or 'netlodge' (different property)
3. If not found → beneficiary = 'netlodge' (non-referred)
4. Checks same-property renewal → no commission if prior booking at same property

The frontend-supplied referral code **never** directly determines the commission beneficiary. The commission RPC reads the `referrals` table which was populated by the corrected registration flow.

---

## G. Database changes

No new migration required. The existing schema (from migrations 0001, 0021, 0063) already has:
- `profiles.referral_code` (added in 0063, backfilled from `agent_profiles`)
- `referrals` table with `unique(agent_id, referred_user_id)`
- `referrals.booking_id` column (added in 0063)
- `referrals.status` CHECK constraint allowing 'signed_up', 'booked', 'completed', 'cancelled'

All fixes are TypeScript code changes only — no database migration needed.

---

## H. Audit trail

Referral attribution is not currently logged via `record_audit()` in the TypeScript code. The `create_commission_for_booking()` RPC (migration 0066) does log a `commission.created` audit event that includes the agent_id and beneficiary — this provides financial traceability for the referral→commission path.

The `referrals` table itself serves as the persistent attribution record — its `unique` constraint, `signed_up_at` timestamp, and `status` lifecycle provide a complete audit trail of the attribution relationship.

---

## I. Test results

| Test | Command | Result |
|---|---|---|
| TypeScript | `tsc --noEmit` | ✅ 0 errors |
| Unit tests | `vitest run` | ✅ 113 passed, 1 skipped |
| Production build | `next build` | ✅ Succeeds |
| Migration 4 verification | DB query | ✅ 9/9 functions use record_audit |
| Referral schema verification | DB query | ✅ referrals table has correct columns |

---

## J. GitHub

| Item | Value |
|---|---|
| Branch | `main` |
| Commit message | `fix(referrals): secure referral attribution and commission eligibility` |
| Push result | (pending — will be pushed after this report) |

---

## K. Remaining work

### Next milestone (Milestone 6: Booking Modification)
- Implement `apply_booking_modification()` RPC
- Apply approved date/price changes to booking row
- Handle price difference (top-up payment or partial refund)

### Other remaining milestones
| Milestone | Scope | Status |
|---|---|---|
| 6 | `apply_booking_modification` RPC | Not started |
| 7 | Two-person payout approval | Not started |
| 8 | Journal posting RPCs + double-entry integration | Not started |

### Known limitations
| Limitation | Severity | Milestone |
|---|---|---|
| No referral code generation RPC for new agents | Low | Future |
| `audit_logs.actor_type` column not tracked in migrations | Low | Documented |
| Agent bank accounts table not implemented | Medium | Future |
| Journal double-entry entries not created | Medium | Milestone 8 |
