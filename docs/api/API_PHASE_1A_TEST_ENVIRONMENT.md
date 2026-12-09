# API_PHASE_1A_TEST_ENVIRONMENT

**Phase:** API-1A
**Date:** 2026-11-26
**Branch:** `feature/api-1a-test-foundation`

## Executive summary

Two test environments, clearly separated by safety:

1. **Sandbox-safe unit environment** (Vitest, node env, mocked Supabase) — runs anywhere, no external dependencies, no secrets. **This is what API-1A established and verified.**
2. **Live integration environment** (existing `scripts/tests/` + Next.js dev server + TEST Supabase + Paystack TEST + Upstash) — required for the 24 existing HTTP integration tests + the 33 BLOCKED stubs. **NOT available in this sandbox** (`.env.local` absent). Documented here so a live env can be provisioned.

## 1. Sandbox-safe unit environment (VERIFIED)

### Runtime
- **Node.js** v24.22.3 (or Bun 1.3.14)
- **Vitest** 5.1.0 (installed, working)
- **@vitest/coverage-v8** 5.1.2 (installed this phase)

### Configuration
- `vitest.config.ts` (created this phase):
  - `environment: "node"`
  - `include: src/__tests__/**/*.test.ts` (unit + mocked-authz + BLOCKED stubs)
  - `exclude: node_modules, scripts/tests, .next` (existing live tests NOT discovered by Vitest)
  - Coverage: v8 provider, includes the 6 audited lib modules, reports to `./coverage/`
  - Path alias `@` → `./src` (matches `tsconfig.json`)

### Mocking strategy
- `vi.mock("server-only", () => ({}))` — the `server-only` package throws outside a server context; mocked to a no-op so `authorization.ts` + `rate-limit.ts` + `response.ts` (transitively) load under Vitest.
- `vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => mockClient) }))` — the SSR Supabase client is replaced with a controllable mock. The `let mockClient` is declared at module scope so the hoisted factory closes over it; `beforeEach` reassigns a fresh instance.
- No other modules are mocked. The Zod schemas, error codes, response helpers, Paystack pure functions, and `AuthError` class run against their real implementations.

### Environment variables required
**None.** The unit tests do not read any environment variables. The rate-limit tests explicitly `delete process.env.UPSTASH_REDIS_REST_URL/TOKEN` in `beforeEach` to test the fail-closed/fail-open paths.

### How to run
```bash
# From the repo root, clean checkout:
bun install                              # or npm install
bun run test:unit                        # 165 pass + 33 skip
bun run test:unit:coverage               # + coverage report in ./coverage/
bun run test:ci                          # typecheck + lint + coverage
```

### Safety guarantees
- ❌ No database connection (Supabase mocked)
- ❌ No network calls (Paystack/Upstash network fns not invoked)
- ❌ No real payments, emails, SMS
- ❌ No credentials read from disk or env
- ❌ No writes to any persistent store
- ✅ Reproducible across runs (deterministic mocks)

## 2. Live integration environment (DOCUMENTED — BLOCKED in sandbox)

### What it requires
The existing 24 `scripts/tests/*.test.ts` files + 22 `scripts/tests/run-*.sh` runners need:

| Requirement | Variable / resource |
|---|---|
| Next.js dev server | `npx next dev -p 3001` (started by each runner) |
| TEST Supabase URL | `NEXT_PUBLIC_SUPABASE_URL` |
| TEST Supabase anon key | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| TEST Supabase service-role key | `SUPABASE_SECRET_KEY` |
| Paystack TEST secret | `PAYSTACK_SECRET_KEY` (`sk_test_*`) |
| Upstash Redis REST URL | `UPSTASH_REDIS_REST_URL` |
| Upstash Redis REST token | `UPSTASH_REDIS_REST_TOKEN` |
| Payouts flag | `PAYOUTS_ENABLED=false` (must remain false) |
| Site URL | `NEXT_PUBLIC_SITE_URL` |
| Seed data | `python3 scripts/db/seed_public_discovery.py` (run by booking runner) |

All of the above live in `.env.local` (gitignored). **`.env.local` is absent in this sandbox**, so the live integration tests cannot run here.

### How to run (when a live env is available)
```bash
# Create .env.local with TEST credentials (never PROD, never commit it)
cp .env.example .env.local
# Edit .env.local with TEST values

# Run a single integration suite:
bash scripts/tests/run-booking-tests.sh
bash scripts/tests/run-payment-tests.sh
bash scripts/tests/run-finance-tests.sh
bash scripts/tests/run-role-mgmt-tests.sh
bash scripts/tests/run-rate-limit-tests.sh
# ... (22 runners total)

# Run the real Paystack e2e (requires sk_test_*):
npx tsx scripts/tests/e2e-paystack-real.test.ts
```

### Safety controls for the live env
- **TEST project only.** Never point `.env.local` at PROD. The service-role key bypasses RLS — a PROD key would let tests create/delete real users + bookings.
- **`PAYOUTS_ENABLED=false`** must remain false in test. Payout execution is gated.
- **Paystack TEST mode** (`sk_test_*`) — no real money moves; transfers succeed immediately with no real funds.
- **Idempotent seed** — `seed_public_discovery.py` is idempotent; re-running is safe.
- **Test-user cleanup** — each test creates users with `studA_${ts}@test.netlodge` timestamps and deletes them via `admin.auth.admin.deleteUser()` at the end. A crash may leave orphan test users; the next run's timestamp avoids collisions.
- **No destructive schema ops** — the integration tests create/delete rows (users, properties, bookings) but never drop tables or run migrations.

### Test data hygiene
- Test users use `@test.netlodge` email suffix + a `Date.now()` timestamp to avoid collisions.
- No real customer data is used. Test fixtures are generated per-run.
- The service-role key is used ONLY for fixture setup (create users, assign roles, seed properties) — all actual API assertions go through the authenticated anon-key client + cookie session.

## 3. CI environment (PROPOSED — not yet implemented)

A GitHub Actions workflow should run the sandbox-safe gates on every PR:

```yaml
name: api-tests
on: [push, pull_request]
jobs:
  unit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v1
      - run: bun install --frozen-lockfile
      - run: bun run test:ci    # typecheck + lint + coverage
      - uses: actions/upload-artifact@v4
        with:
          name: coverage
          path: coverage/
```

**Integration tests in CI** require either:
- (a) A dedicated CI TEST Supabase project with secrets in GitHub Actions secrets, OR
- (b) A local Postgres + supabase-style seed in a CI service container.

This is deferred to Chief Engineer decision (see TEST_STRATEGY §8).

## 4. Environment variable reference (no secret values)

| Variable | Used by | Required for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | All Supabase clients | Integration tests |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser + SSR client | Integration tests |
| `SUPABASE_SECRET_KEY` | Admin client (service-role) | Integration tests (fixture setup) |
| `PAYSTACK_SECRET_KEY` | Paystack server lib + webhook | Integration + e2e tests |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Client Paystack init | E2e tests |
| `UPSTASH_REDIS_REST_URL` | Rate limiter | Rate-limit integration tests |
| `UPSTASH_REDIS_REST_TOKEN` | Rate limiter | Rate-limit integration tests |
| `PAYOUTS_ENABLED` | Payout gate | Must be `false` in all test envs |
| `NEXT_PUBLIC_SITE_URL` | Email links, CORS | Integration tests |
| `CRON_SECRET` | Cron route auth | Cron integration tests (if run) |

**Unit tests (this phase): read NONE of the above.** They are fully self-contained.

## 5. Why the sandbox-safe layer matters

The sandbox-safe unit layer is the **always-runnable safety net**. It does not replace the live integration tests — it complements them:

- **Live integration tests** prove the system works end-to-end against real Supabase RLS, real Paystack signatures, real Upstash rate limiting. They catch integration bugs. But they require a live env + secrets + ~5 min runtime.
- **Sandbox-safe unit tests** prove the security-critical pure logic is correct: the kobo money rule, the error contract, the 404-concealment, the HMAC verification, the authorization decision tree. They run in <1s with no external deps. They are the gate every PR must pass before the slower integration tests.

Together: unit tests on every PR (fast, sandbox-safe), integration tests on a schedule or pre-merge (slow, live env).

---

*This environment is documented and safe. The sandbox-safe layer is verified working. The live integration layer is BLOCKED in this sandbox pending `.env.local` provisioning.*


## 6. TEST integration runner follow-up (2026-12-09)

The branch now includes `scripts/tests/run-all-http-tests.sh`, and `bun run test:integration` invokes it. It discovers and runs all `scripts/tests/run-*.sh` suites sequentially, requiring `.env.local` and TEST credentials. The 22 runner scripts now derive the repository root from their own location instead of using the original hard-coded workstation path. The aggregate runner has not yet been executed against the TEST project; its success must not be inferred from unit CI.
