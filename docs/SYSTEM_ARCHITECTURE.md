# NetLodge — System Architecture

**Last updated:** 2026-11-05
**Stack:** Next.js 16.4.3 (App Router, standalone output) · TypeScript 5 · Tailwind CSS 4 · shadcn/ui · Supabase · Cloudinary · Paystack

---

## 1. Application Architecture

NetLodge is a single Next.js application with two logical layers:

- **Frontend:** Server Components by default, with client components for interactive surfaces. Pages are organised under 7 route groups, one per user role shell + a public marketplace + auth.
- **Backend:** 122 Next.js Route Handlers in `src/app/api/**`, backed by Supabase Postgres (RLS + SECURITY DEFINER RPCs) and three external services (Paystack, Cloudinary, Upstash Redis).

There is **no separate backend service** — every mutation is a server-side Route Handler that talks to Supabase via the SSR client (cookie-bound) or the admin client (service-role, server-only). State is held in Postgres + Supabase Auth cookies; the application layer is stateless and scales horizontally on Vercel.

## 2. Frontend Structure

### Route groups (`src/app/`)

| Group | Pages | Shell |
|---|---|---|
| `(public)` | 15 | `SiteHeader` + `SiteFooter` |
| `(auth)` | 4 | Split-panel auth layout |
| `(student)` | 17 | Student `RoleShell` with sidebar |
| `(landlord)` | 27 | Landlord `RoleShell` with sidebar |
| `(manager)` | 11 | Manager `RoleShell` with sidebar |
| `(agent)` | 10 | Agent `RoleShell` with sidebar |
| `(admin)` | 75 | Admin `RoleShell`; infers role from URL path |

Total: **160 pages**.

### Layout hierarchy

```
src/app/layout.tsx              Root: providers, fonts, anti-flash theme script, metadata
└── src/app/(<group>)/layout.tsx   Per-group: RoleShell + role resolution
    └── src/app/(<group>)/<role>/<page>/page.tsx
```

The admin layout (`src/app/(admin)/layout.tsx`) infers the administrative role from the URL path — `/admin/verification/*` → verification_officer, `/admin/support/*` → support_staff, `/admin/finance/*` → finance_admin, everything else → super_admin. This is the source of the cross-role sidebar switching issue tracked for fix.

### Key shared components (`src/components/`)

- `shared/role-shell.tsx` — sidebar + topbar wrapper used by every role dashboard
- `shared/page-components.tsx` — `PageHeader`, `PageContainer`, `EmptyState`, `ErrorState`
- `shared/notification-bell.tsx` — realtime unread counter
- `shared/safe-image.tsx` — Cloudinary-aware Next.js Image wrapper
- `shared/messaging-page.tsx` — unified conversation UI
- `shared/referrals-content.tsx` — referral dashboard (reused across student/landlord/agent)
- `shared/two-factor-card.tsx` — MFA enrollment card (UI ready, awaiting Supabase MFA wiring)
- `public/site-header.tsx`, `public/site-footer.tsx` — marketplace chrome
- `admin/admin-page-components.tsx` — admin-specific helpers

### shadcn/ui primitives (`src/components/ui/`)

Full New York-style set: `accordion`, `alert`, `alert-dialog`, `avatar`, `badge`, `breadcrumb`, `button`, `calendar`, `card`, `carousel`, `chart`, `checkbox`, `collapsible`, `command`, `context-menu`, `dialog`, `drawer`, `dropdown-menu`, `form`, `hover-card`, `input`, `input-otp`, `label`, `menubar`, `navigation-menu`, `pagination`, `popover`, `progress`, `radio-group`, `resizable`, `scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `slider`, `sonner`, `switch`, `table`, `tabs`, `textarea`, `toast`, `toaster`, `toggle`, `toggle-group`, `tooltip`.

### State management

- **Server state:** TanStack Query via `src/components/shared/query-provider.tsx`
- **Auth state:** Supabase SSR cookie session, refreshed in `src/proxy.ts` middleware
- **Theme state:** `next-themes` with light/dark/system + anti-flash script in root layout
- **i18n state:** `src/lib/i18n/context.tsx` (4 locales: en, ig, yo, ha)
- **Local UI state:** React Hook Form + Zod for forms (`src/lib/validators/index.ts`)

## 3. Backend Structure

### API routes (`src/app/api/`)

122 Route Handlers organised by domain:

| Path prefix | Routes | Purpose |
|---|---|---|
| `/api/auth/*` | 2 | Lockout check + record-login |
| `/api/payments/*` | 2 | Initiate + verify |
| `/api/paystack/*` | 2 | Webhook + chargeback webhook |
| `/api/bookings/*` | 1 | Move-in/out |
| `/api/booking-modifications/*` | 3 | Request + approve + reject |
| `/api/student/*` | 7 | Notifications, support tickets |
| `/api/landlord/*` | 4 | Bank details, staff assign, bulk pricing |
| `/api/agent/*` | 4 | Referrals, commissions, bank details |
| `/api/admin/*` | 50+ | Verification, support, finance, users, settings, DSAR, etc. |
| `/api/cron/*` | 5 | Reconciliation, retention, process-deletions, saved-searches, process-agent-commissions |
| `/api/uploads/*` | 5 | Property image, room photo, room media, verification evidence, ticket attachment, signed-url |
| `/api/account/*` | 4 | Consent, DSAR submit, delete-request, delete-cancel |
| `/api/notifications/*` | 3 | Push subscribe, send-email, SMS send |
| `/api/reviews/*` | 2 | Create + respond |
| `/api/referrals/*` | 1 | List user referrals |
| `/api/referral/click` | 1 | Anonymous referral click tracking |
| `/api/saved-searches/*` | 2 | CRUD |
| `/api/maintenance` | 1 | Maintenance request |
| `/api/chat` | 1 | Z.ai-powered chat widget |
| `/api/health` | 1 | Liveness + readiness |
| `/api/analytics/track` | 1 | GA4 event forwarding |

### Service layer (`src/lib/supabase/`)

Each domain has a service module that wraps Supabase calls and centralises business rules:

- `auth-service.ts` — sign-in, sign-up, role resolution, lockout checks
- `property-service.ts` + `property-server.ts` — property CRUD + public reads
- `payment-service.ts` — payment lifecycle
- `finance-service.ts` — refunds, payouts, reconciliation, disputes, accounting
- `admin-service.ts` — verification case review, settings changes
- `support-service.ts` + `student-support-service.ts` — tickets, conversations, KB
- `notification-service.ts` — in-app notifications
- `ndpa-service.ts` — consent, DSAR, account deletion
- `landlord-service.ts` — landlord-scoped operations
- `review-service.ts` — reviews + responses
- `storage-service.ts` — Cloudinary signed URLs
- `booking-modification-service.ts` — modification workflow

### Admin client (`src/lib/supabase/admin.ts`)

Server-only client using `SUPABASE_SECRET_KEY` (service role). Bypasses RLS. Used exclusively for migrations, privileged admin operations (user suspension, role changes), webhook verification, and login-event recording. Never bundled into the browser; throws if `process.env.SUPABASE_SECRET_KEY` is missing.

### Middleware (`src/proxy.ts`)

- Refreshes Supabase session on every request.
- Redirects unauthenticated users from protected routes to `/login?redirect=...`.
- Validates `redirect` param against open-redirect attacks (must start with `/`, not `//`, not `javascript:`, not `data:`, no backslashes).
- Enforces onboarding gate for students and landlords (`profile_completed` flag); admins exempt.
- Resolves highest-privilege role when a user has multiple roles (priority: super_admin=7 → student=1).

## 4. Database

### Supabase Postgres

- **Engine:** PostgreSQL 17 via Supabase.
- **Connection:** PgBouncer transaction-mode pooler, 200 max connections.
- **Test project:** `mmepornkpjfuvsmbzrlg` (currently active).
- **Prod project:** `psmjjypiulliudepiurx` (provisioned, not cut over).
- **Schema:** 77 application tables across 8 domains (profiles, marketplace, financial, verification, support, security, notifications, system).
- **RPCs:** 95 SECURITY DEFINER functions, all with `set search_path = public`.
- **RLS:** Enabled on every application table; 244+ policies across migrations.
- **Triggers:** `handle_new_user` (auto-creates profile + role + referral_code), `refresh_property_counters` on floor/unit changes, prevent-update/delete on audit logs, ledger, journal entries, dispute transitions.

### Prisma (`prisma/schema.prisma`)

A minimal SQLite Prisma schema is configured for the build-time standalone output and a few server actions that don't touch Supabase. The Supabase schema is the authoritative source of truth and is managed via raw SQL migrations — Prisma is NOT used to manage the Supabase schema.

## 5. Authentication

- **Provider:** Supabase Auth (email + password + Google OAuth).
- **Session:** JWT in HTTP-only cookies, refreshed in middleware on every request.
- **Roles:** 8 roles stored in `user_roles` table (`student`, `landlord`, `property_manager`, `agent`, `verification_officer`, `support_staff`, `finance_admin`, `super_admin`).
- **Role assignment:** `set_user_role` RPC (super_admin only). Default role on registration is `student`; non-student marketplace users (landlord, manager, agent) get a secondary `student` role for unified consent/NDPA flows.
- **Middleware:** `src/proxy.ts` resolves highest-privilege role and enforces onboarding gate.
- **MFA:** UI scaffolding exists (`src/components/shared/two-factor-card.tsx`); Supabase Auth MFA enrollment flow not yet wired.
- **Client-side rate limiting:** `src/lib/security/auth-rate-limit.ts` — 5 attempts per minute, 5-minute lockout after max attempts.

## 6. Third-Party Integrations

| Integration | Purpose | Server module | Webhook |
|---|---|---|---|
| **Paystack** | Payments, refunds, transfers (payouts), bank resolve | `src/lib/paystack/server.ts` | `/api/paystack/webhook` (HMAC-SHA512), `/api/paystack/chargeback-webhook` |
| **Cloudinary** | Image + video + PDF storage; signed uploads + signed URLs | `src/lib/cloudinary/server.ts` | — |
| **Supabase Storage** | Backup storage for `property-images`, `verification-evidence`, `ticket-attachments` buckets | `src/lib/supabase/storage-service.ts` | — |
| **Upstash Redis** | Distributed rate limiting (token bucket) | `src/lib/security/api-security.ts` | — |
| **Resend** | Transactional email | `src/lib/notifications/email.ts` | — |
| **Termii** | SMS (8 categories) | `src/lib/notifications/sms.ts` | — |
| **Google Analytics 4** | Marketing + funnel analytics | `src/components/shared/google-analytics.tsx`, `src/lib/analytics/events.ts`, `/api/analytics/track` | — |
| **Z.ai Web Dev SDK** | Chat widget LLM | `src/app/api/chat/route.ts` (server-only) | — |
| **Leaflet + react-leaflet** | Property maps | `src/components/public/property-map.tsx` | — |
| **jsPDF** | Receipt PDF generation | `src/lib/utils/receipt-pdf.ts` | — |
| **Recharts** | Admin dashboard charts | `src/components/ui/chart.tsx` | — |

## 7. Background Jobs

Five Vercel cron jobs registered in `vercel.json`:

| Path | Schedule | Purpose | Auth |
|---|---|---|---|
| `/api/cron/reconciliation` | `0 2 * * *` (daily 2 AM) | Compare local payments with Paystack verify; flag discrepancies | `CRON_SECRET` |
| `/api/cron/retention` | `0 5 * * *` (daily 5 AM) | Apply file retention policy; delete expired files | `CRON_SECRET` |
| `/api/cron/process-deletions` | `30 5 * * *` (daily 5:30 AM) | Process 14-day-old account deletion requests | `CRON_SECRET` |
| `/api/cron/saved-searches` | `0 6 * * *` (daily 6 AM) | Process saved search digests | `CRON_SECRET` |
| `/api/cron/process-agent-commissions` | `0 7 * * *` (daily 7 AM) | Process eligible agent commissions (post-cooling-off) | `CRON_SECRET` |

All cron endpoints use `timingSafeEqual` from `src/lib/security/timing-safe.ts` to compare the Bearer token against `CRON_SECRET`.

There is no separate message queue — all operations are synchronous. The Paystack webhook acts as a lightweight event queue for `charge.success`, `charge.failed`, and `refund.processed` events.

## 8. Deployment

### Vercel (default)

- **Framework:** Next.js (auto-detected).
- **Build command:** `next build` (produces standalone output via `output: "standalone"` in `next.config.ts`).
- **Node.js:** 20.x.
- **Cron jobs:** 5 jobs registered (see above).
- **Security headers:** Set in `next.config.ts` `headers()` function — HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, Content-Security-Policy (production drops `unsafe-eval`), COOP, CORP.
- **Cache headers:** `Cache-Control: no-store` for all `/api/*`, `/student/*`, `/landlord/*`, `/manager/*`, `/agent/*`, `/admin/*` routes.
- **Domain:** `https://netlodge.vercel.app` (preview); custom domain pending.

### Docker (`Dockerfile`)

Multi-stage build:

- **Stage 1 (deps):** `node:20-alpine`, installs Bun, runs `bun install --frozen-lockfile`.
- **Stage 2 (builder):** Copies deps + source, runs `bun run build`.
- **Stage 3 (runner):** `node:20-alpine`, `NODE_ENV=production`, creates non-root user `nextjs:nodejs` (UID/GID 1001), copies standalone output + static assets, exposes port 3000, adds `HEALTHCHECK` hitting `/api/health`.

```bash
docker build -t netlodge .
docker run -p 3000:3000 \
  -e NEXT_PUBLIC_SUPABASE_URL=... \
  -e SUPABASE_SECRET_KEY=... \
  -e PAYSTACK_SECRET_KEY=... \
  netlodge
```

Compatible with Kubernetes, ECS, Cloud Run, Docker Swarm.

### Migration runner

`scripts/apply-migrations.ts` — connects via Supabase pooler, splits SQL into statements (respects `$$` blocks), runs each individually, reports failures but continues, idempotent (skips already-applied migrations tracked in `netlodge_internal._migrations`).

`scripts/bootstrap-supabase.ts` — applies all migrations + creates 6 test user accounts + verifies tables/buckets/test accounts. Refuses to run against the known production project unless `NETLODGE_BOOTSTRAP_ALLOW_PROD=1`.

`scripts/check-migration-parity.ts` — compares local migration files against the `_migrations` table to detect drift.
