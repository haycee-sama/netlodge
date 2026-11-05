# NetLodge — Environment Setup

**Last updated:** 2026-10-28

This guide walks through setting up a complete local development environment for NetLodge. The application is fully connected to a live Supabase backend — there is no mock or fixture mode in production code paths.

---

## 1. Prerequisites

- **Node.js** 20+ or **Bun** (Bun is used in this repo)
- **Git**
- A **Supabase** account (free tier is fine for development)
- A **Paystack** business account in test mode
- A **Cloudinary** account (free tier is fine)
- Optional: an **Upstash Redis** account for distributed rate limiting
- Optional: a **Resend** account for transactional email

---

## 2. Install dependencies

```bash
git clone <repo-url> netlodge
cd netlodge
bun install
```

---

## 3. Environment variables

Copy the template and fill in real values:

```bash
cp .env.example .env
```

**Never commit `.env`** — it is gitignored. Never paste real secret values into documentation, chat or screenshots. Below is a description of each variable — actual values live only in `.env` or your deployment provider's secret store.

### 3.1 Supabase (required)

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Dashboard → Settings → API → Project URL. Safe for browser. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase anon/publishable key. Safe for browser. |
| `SUPABASE_SECRET_KEY` | Supabase service-role key. **Server only** — bypasses RLS. Never expose to browser. |
| `SUPABASE_DB_PASSWORD` | Database password. Used only by `scripts/apply-migrations.ts`. |

### 3.2 Cloudinary (required for image uploads)

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Cloud name. Safe for browser. |
| `CLOUDINARY_CLOUD_NAME` | Same value, server-side alias. |
| `CLOUDINARY_API_KEY` | API key. **Server only.** |
| `CLOUDINARY_API_SECRET` | API secret. **Server only — never expose.** |

All property images, room photos, verification evidence and ticket attachments are uploaded to Cloudinary with signed URLs. Cloudinary auto-optimises (`f_auto, q_auto`) and serves via global CDN.

### 3.3 Paystack test mode (required)

| Variable | Notes |
|----------|-------|
| `PAYSTACK_SECRET_KEY` | Must start with `sk_test_`. **Server only.** The refund function refuses live keys. |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Test public key (`pk_test_*`). Safe for browser. |
| `PAYOUTS_ENABLED` | `true` enables Paystack `/transfer` calls. Only enable with test keys. |

### 3.4 Application

| Variable | Notes |
|----------|-------|
| `NEXT_PUBLIC_SITE_URL` | Deployed site URL — used for Paystack callback URL + CSRF origin validation. Preview deployments (`*.vercel.app`) are auto-allowed. |

### 3.5 Optional

| Variable | Notes |
|----------|-------|
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Distributed rate limiting across replicas. Without these, rate limiting is in-memory per-instance. |
| `CRON_SECRET` | Strong random string protecting `/api/cron/*` endpoints. Generate with `openssl rand -hex 32`. |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | GA4 measurement ID (starts with `G-`). |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Transactional email. Sender domain must be verified in Resend. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` / `NEXT_PUBLIC_SUPPORT_PHONE` / `NEXT_PUBLIC_BUSINESS_ADDRESS` | Public-facing contact details shown in footer + contact page. |

### 3.6 Test-only escape hatches

| Variable | Notes |
|----------|-------|
| `NETLODGE_TEST_DB` | Supabase project ref for a separate test database. |
| `NETLODGE_ALLOW_PROD_TESTS` | **Never set in production.** Allows test scripts to run against the known production project. |
| `NETLODGE_BOOTSTRAP_ALLOW_PROD` | **Never set in production.** Allows `bootstrap-supabase.ts` to run against the known production project. |
| `SUPABASE_POOLER_HOST` | Override pooler hostname if your Supabase project is in an uncommon region. |

---

## 4. Database setup

### 4.1 Create a Supabase project

1. Go to https://supabase.com/dashboard/new
2. Pick a name, set a strong DB password, choose a region close to your users (e.g. `eu-west-1` for Nigeria-bound traffic via Europe).
3. Wait for provisioning to complete.
4. Note the **project ref** (the random string in the dashboard URL).

### 4.2 Apply migrations

All 87 SQL migrations in `supabase/migrations/` are applied by the migration runner:

```bash
bun run scripts/apply-migrations.ts
```

The script:
- Reads Supabase credentials from `.env`
- Connects via the pooler (tries common regions; override with `SUPABASE_POOLER_HOST`)
- Applies migrations in order `0001` → `0085`
- Is idempotent — already-applied migrations are skipped

### 4.3 Bootstrap test accounts (optional)

For a fresh project, the bootstrap script applies all migrations + creates test accounts:

```bash
bun run scripts/bootstrap-supabase.ts
```

The script refuses to run against the known production project (`psmjjypiulliudepiurx`) unless `NETLODGE_BOOTSTRAP_ALLOW_PROD=1` is set.

### 4.4 Configure Supabase Auth

In Supabase Dashboard → Authentication → URL Configuration:
- **Site URL**: `http://localhost:3000` for local dev
- **Redirect URLs**: add `http://localhost:3000/auth/callback`
- **Email confirmations**: enabled

### 4.5 Verify schema

Run the schema integrity unit test:

```bash
bun run test:unit -- schema-integrity
```

This confirms that the generated types in `src/lib/supabase/database.types.ts` match the live database.

---

## 5. Third-party service setup

### 5.1 Paystack test mode

1. Create a Paystack business account at https://paystack.com/signup
2. Dashboard → Settings → API Keys & Webhooks
3. Copy the **Test Secret Key** (`sk_test_*`) and **Test Public Key** (`pk_test_*`)
4. Dashboard → Settings → API Keys & Webhooks → Webhook URL: `http://localhost:3000/api/paystack/webhook` (use a tunnel like ngrok for local webhook testing)
5. Subscribe to events: `charge.success`, `charge.failed`
6. Test cards: `4084 0840 8408 4081` (success), `4084 0000 0000 0002` (decline)

### 5.2 Cloudinary

1. Create an account at https://cloudinary.com
2. Dashboard → top-right corner: copy the **Cloud Name**
3. Dashboard → Settings → API Keys: copy the **API Key** and **API Secret**
4. Enable unsigned uploads for the `property-images`, `room-photos`, `verification-evidence`, and `ticket-attachments` folders (or use signed uploads server-side, which is the default in this codebase)

### 5.3 Upstash Redis (optional)

1. Create a database at https://upstash.com
2. Database → REST API section: copy the **REST URL** and **REST Token**
3. Without these, rate limiting falls back to in-memory per-instance — fine for single-instance local dev

### 5.4 Resend (optional)

1. Create an account at https://resend.com
2. Verify your sender domain (e.g. `notifications.netlodge.com`)
3. API Keys → Create API key → copy `re_*`

---

## 6. Run the app

```bash
bun run dev          # http://localhost:3000
```

The dev server logs to `dev.log` — check it if something looks off.

---

## 7. Run the tests

```bash
bun run test:unit    # Vitest — 113 unit tests
bun run test:e2e     # Playwright — 148 browser tests
```

The Playwright tests boot their own dev server instance — do not run them while `bun run dev` is running on port 3000.

---

## 8. Common issues

- **"Supabase URL not set"** — you forgot to copy `.env.example` to `.env`, or you didn't restart `bun run dev` after editing `.env`.
- **Migration runner can't connect** — set `SUPABASE_POOLER_HOST` to your project's pooler hostname (visible in Dashboard → Database → Connection string).
- **Paystack webhook not arriving in local dev** — Paystack cannot reach `localhost`. Use ngrok or similar tunnel.
- **Rate limit failing closed** — `UPSTASH_REDIS_REST_URL` is set but unreachable. Either fix the connection or unset both `UPSTASH_*` variables to fall back to in-memory.
