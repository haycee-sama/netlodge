# NetLodge — Deployment Guide

**Last updated:** 2026-10-28

This guide covers deployment to **Vercel** (primary target) and an alternative **Docker** deployment for any container orchestration platform (Kubernetes, ECS, Cloud Run).

---

## 1. Vercel deployment (primary)

### 1.1 Prerequisites

- A Vercel account with the NetLodge repo connected
- A Supabase project with all 87 migrations applied (see `docs/ENVIRONMENT_SETUP.md`)
- Paystack test-mode keys (`sk_test_*` + `pk_test_*`)
- Cloudinary credentials

### 1.2 Build configuration

Vercel auto-detects Next.js. No manual build config is required — the `next.config.ts` in the repo specifies standalone output. The default Vercel build command (`next build`) is used.

**Node.js version**: set to 20.x in Vercel → Project → Settings → General → Node.js Version.

### 1.3 Environment variables

Set the following in Vercel → Project → Settings → Environment Variables. Create separate values for **Production**, **Preview**, and **Development** as noted.

| Variable | Server only? | Environments |
|----------|--------------|--------------|
| `NEXT_PUBLIC_SUPABASE_URL` | No | Production + Preview + Development |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No | Production + Preview + Development |
| `SUPABASE_SECRET_KEY` | Yes | Production + Preview + Development |
| `SUPABASE_DB_PASSWORD` | Yes | Development only (run migrations locally) |
| `PAYSTACK_SECRET_KEY` (must start `sk_test_`) | Yes | Production + Preview + Development |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | No | Production + Preview + Development |
| `NEXT_PUBLIC_SITE_URL` | No | Production (prod domain) + Preview (preview domain) + Development (`http://localhost:3000`) |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | No | Production + Preview + Development |
| `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Yes | Production + Preview + Development |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Yes | Production (recommended) |
| `CRON_SECRET` | Yes | Production only |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Yes | Production + Preview |

**Critical**: `SUPABASE_SECRET_KEY`, `PAYSTACK_SECRET_KEY`, `CLOUDINARY_API_SECRET`, `SUPABASE_DB_PASSWORD`, `CRON_SECRET`, `UPSTASH_REDIS_REST_TOKEN`, and `RESEND_API_KEY` must **never** have the `NEXT_PUBLIC_` prefix.

### 1.4 Cron jobs

`vercel.json` registers 5 daily cron jobs. Vercel automatically invokes them at the configured schedule:

| Path | Schedule | Purpose |
|------|----------|---------|
| `/api/cron/reconciliation` | `0 2 * * *` | Reconcile payments against Paystack |
| `/api/cron/retention` | `0 5 * * *` | Enforce file retention / deletion schedules |
| `/api/cron/process-deletions` | `30 5 * * *` | Process pending account deletions |
| `/api/cron/saved-searches` | `0 6 * * *` | Run saved searches and send alerts |
| `/api/cron/process-agent-commissions` | `0 7 * * *` | Credit agent commissions and schedule payouts |

Each endpoint authenticates via the `CRON_SECRET` header (or query param). Without it, the endpoint returns 401.

After deployment, verify in Vercel → Project → Cron Jobs that all 5 jobs are registered.

### 1.5 Database migration process

Migrations are **not** run automatically by Vercel. Apply them locally before deploying:

```bash
# Locally, with SUPABASE_DB_PASSWORD and SUPABASE_SECRET_KEY set in .env
bun run scripts/apply-migrations.ts
```

The script is idempotent — already-applied migrations are skipped. For a brand-new project, use the bootstrap script instead:

```bash
bun run scripts/bootstrap-supabase.ts
```

The bootstrap script applies all migrations + creates test accounts. It refuses to run against the known production project unless `NETLODGE_BOOTSTRAP_ALLOW_PROD=1` is set.

### 1.6 Custom domain

1. Vercel → Project → Settings → Domains → add your custom domain
2. Update `NEXT_PUBLIC_SITE_URL` to the new domain
3. Update Supabase Auth → Site URL + Redirect URLs
4. Update Paystack webhook URL to `https://your-domain.com/api/paystack/webhook`

### 1.7 Post-deployment verification

After the first deploy, verify:

1. **Auth** — sign in with a real account; confirm redirect to dashboard
2. **CSRF** — a POST from a foreign origin is rejected with 403
3. **Paystack** — initialise a test payment; confirm redirect to `checkout.paystack.com`
4. **Webhook** — complete a test payment; confirm the booking is confirmed in the DB
5. **Storage** — upload a property image; confirm it appears in the listing
6. **Rate limit** — send 10 rapid requests to `/api/payments/initiate`; confirm 429
7. **Cron** — visit `/api/cron/reconciliation` without auth → 401; with `CRON_SECRET` → 200
8. **Headers** — check response headers in devtools; confirm HSTS + `X-Frame-Options: DENY`
9. **Health** — `GET /api/health` returns 200

---

## 2. Docker alternative deployment

A multi-stage `Dockerfile` is included for any container platform (Kubernetes, AWS ECS, Google Cloud Run, Azure Container Apps).

### 2.1 Build the image

```bash
docker build -t netlodge:latest .
```

The Dockerfile:
- **Stage 1 (deps)**: installs dependencies with Bun
- **Stage 2 (builder)**: runs `next build`, producing standalone output
- **Stage 3 (runner)**: copies standalone build + static assets, runs as non-root `nextjs` user, exposes port 3000, defines a health check against `/api/health`

### 2.2 Run the container

```bash
docker run -d \
  --name netlodge \
  -p 3000:3000 \
  --env-file .env.production \
  --restart unless-stopped \
  netlodge:latest
```

### 2.3 Container orchestration notes

- Configure a **liveness probe** on `GET /api/health` (the Dockerfile already defines a `HEALTHCHECK`).
- Configure a **readiness probe** on `GET /` to verify the app can serve traffic.
- Set **CPU/memory requests** based on observed usage; the standalone build is lightweight (~150 MB resident).
- For multi-replica deployments, **configure Upstash Redis** for distributed rate limiting — without it, rate limits are per-instance.
- Configure your ingress/load balancer to terminate TLS and forward `X-Forwarded-For` for correct rate-limit keying.

### 2.4 Migration on container platforms

Run migrations as an **init container** (Kubernetes) or a **pre-deploy task** (ECS) using the same script:

```bash
bun run scripts/apply-migrations.ts
```

This requires `SUPABASE_DB_PASSWORD` and `SUPABASE_SECRET_KEY` to be available to the migration job.

---

## 3. Rollback

- **Vercel**: every deployment gets a unique URL. Instant rollback via Vercel → Project → Deployments → … → Promote to Production.
- **Docker**: keep the previous image tag and roll back via your orchestrator's deployment rollback command.

Database migrations are **forward-only** by default — write a reversing migration if you need to roll back schema changes.

---

## 4. Further reading

- `docs/DEPLOYMENT.md` — operational runbook with detailed Supabase, Paystack and Vercel dashboard walk-throughs
- `docs/ENVIRONMENT_SETUP.md` — local development setup
- `docs/PRODUCTION_READINESS_CHECKLIST.md` — pre-launch checklist
- `docs/ARCHITECTURE.md` — system design, caching, rate limits
