# Priority 3 — Fresh TEST Database & Migration Replay

**Programme:** Final Security, Migration & Operational Remediation
**Priority:** 3 (Fresh TEST database + migration replay)
**Inspection base:** `a65840aa27425f940991c50d878f19c63ddc94e5`
**Status:** **BLOCKED.** No isolated TEST database or Supabase environment is
available in this sandbox. This is the same blocker as the prior consolidated
closure programme (Batch C). No static inspection is substituted for replay
evidence.

---

## 1. Infrastructure re-check

| Capability | Available? |
|---|---|
| Local `postgres` / `psql` / `initdb` binaries | ✗ absent |
| Docker (`docker run postgres`) | ✗ absent |
| Supabase CLI (`supabase start` / `db reset`) | ✗ absent |
| Passwordless `sudo` (to `apt install postgresql`) | ✗ requires password |
| `apt-get` without root | ✗ needs root |
| `DATABASE_URL` / `SUPABASE_*` env vars set | ✗ none set |
| Real `.env.local` / `.env.test` | ✗ only `.env.example` (template placeholders) |

The environment is unchanged from the prior programme's Batch C investigation.

---

## 2. Why a vanilla Postgres instance would not suffice

The migration chain has deep Supabase-platform dependencies (confirmed in
P2/Batch C):

| Dependency | Migrations affected |
|---|---|
| `auth.uid()` (Supabase Auth schema) | 27 |
| `authenticated` role | 96 |
| `service_role` | 85 |
| `anon` role | 71 |
| `storage.*` schema | 8 |
| `supabase_admin` role | 1 |

A faithful replay requires either the Supabase CLI's local stack
(`supabase start`, which needs Docker) or a live Supabase TEST project with
the `auth`, `storage`, and `realtime` schemas pre-provisioned. Neither is
available.

---

## 3. What would be required to unblock

Per the programme rule ("If no isolated database is available, preserve the
BLOCKED status and report exactly what infrastructure is needed"):

1. **An isolated TEST Supabase project** (fresh, empty, no user/financial
   data) — OR a Docker-capable sandbox to run `supabase start` locally.
2. **Real TEST credentials** in `.env.local`:
   - `DATABASE_URL` (direct connection, port 5432 — pgbouncer 6543 doesn't
     support all DDL)
   - `SUPABASE_SECRET_KEY` (service role)
   - `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `PAYSTACK_SECRET_KEY` (TEST mode `sk_test_*`) — for payment/webhook tests
   - `UPSTASH_REDIS_REST_URL`/`TOKEN` — for rate-limit success-path tests
3. **Confirmation that the target contains no user or financial data** (the
   project's `assert_test_db()` guard verifies the project ref
   `mmepornkpjfuvsmbzrlg`, but a genuinely FRESH isolated project would have
   a different ref and need its own guard update).

Once provisioned, the replay procedure is:
1. Apply the 119 forward migrations via `scripts/db/apply_migrations.py`
   (P2-verified: baseline-first, diagnostics/rollbacks excluded).
2. Run the documented bootstrap (`supabase/bootstrap/reference_data.sql`)
   separately.
3. Verify all objects + privileges against the expected schema.
4. Run application compatibility checks (the 34 integration tests from P5).

---

## 4. What was verified instead (P2, no DB)

P2 verified the migration runner's **discovery and ordering logic** without a
database (10/10 unit tests PASS): baseline-first, forward-once, no-rollbacks,
diagnostics-excluded, no-dup-stems, no-malformed, ledger-skip,
failed-not-success, count=119, correct sort. The runner is *ready* to replay
correctly — but cannot execute without a target database.

This is **not** a substitute for replay evidence. A successful runner test
does not prove the migrations apply cleanly to a fresh schema; it only proves
the runner selects and orders them correctly.

---

## 5. Summary

| Item | Status |
|---|---|
| Isolated TEST DB available | **BLOCKED** — no infra |
| Fresh-DB migration replay (0000 → latest) | **BLOCKED** — no target DB |
| Bootstrap/seed validation | **BLOCKED** — same |
| Object/privilege verification post-replay | **BLOCKED** — same |
| Application compatibility checks | **BLOCKED** — same (also P5's 34 tests) |
| Runner readiness (P2) | **PASS** — verified without DB |
| No PROD access, no shared-TEST-as-disposable | **PASS** — neither attempted |

**No files changed in this priority.** No PROD access. No database queried or
mutated. Status preserved as BLOCKED pending infrastructure provisioning
(REQUIRES APPROVAL — infrastructure request).
