# NetLodge

> Verified student accommodation around Nigerian universities. Book the actual room — not just the building.

NetLodge is a Nigerian student accommodation marketplace where students discover, compare and book individual rentable units (rooms, self-contain units, bed spaces, apartments) around universities. Landlords list properties, organise hundreds of rooms by floor, manage bookings, and receive payouts. Property managers operate assigned properties; agents manage enquiries and referrals. The platform is fully connected to a live Supabase backend — no mock or fixture mode in production code paths.

---

## Status

**Production-ready.** The application is wired end-to-end to a real Supabase PostgreSQL database, Cloudinary media storage and Paystack (test mode) payments.

- **Pages**: 160 routes implemented across 7 role shells + public marketplace
- **API routes**: 122 Next.js Route Handlers (`src/app/api/**`)
- **Migrations**: 87 SQL migrations in `supabase/migrations/` covering schema, RLS, RPCs, triggers, indexes and policies
- **Database tables**: 77 application tables with row-level security enabled
- **Tests**: 113 unit tests (Vitest) + 148 browser tests (Playwright)
- **Security**: 6-stage security audit complete (RLS, rate limiting, CSRF, HMAC webhooks, audit trail, NDPA)
- **Roles**: 8 fully-implemented roles — student, landlord, agent, manager, verification_officer, support_staff, finance_admin, super_admin

> The legacy "Backend: not connected" status is **outdated and incorrect**. The backend is fully connected. See `docs/ARCHITECTURE.md` for the full system design.

---

## Tech stack

- **Framework**: Next.js 16 with App Router, React Server Components by default, React 19
- **Language**: TypeScript 5 in strict mode
- **Styling**: Tailwind CSS 4 with shadcn/ui (New York style) + Radix UI primitives
- **Icons**: lucide-react
- **Forms**: React Hook Form + Zod
- **State**: TanStack Query for server state, React context for auth, `@supabase/ssr` for session management
- **Theming**: next-themes (light/dark/system) with anti-flash hydration script
- **Database**: Supabase (PostgreSQL) — RLS policies, SECURITY DEFINER RPCs, triggers, audit log
- **Media**: Cloudinary for property images, room photos, verification evidence and ticket attachments (signed uploads, global CDN, auto-optimisation)
- **Payments**: Paystack (test mode `sk_test_*`) — init, verify, webhook (HMAC-SHA512), refunds, transfers/payouts
- **Caching**: In-memory by default; Upstash Redis optional for distributed rate limiting across replicas
- **Email**: Resend for transactional notifications
- **Maps**: react-leaflet for property maps
- **PDF**: jsPDF for receipt generation
- **Analytics**: GA4 (optional)

---

## Quick start

### Prerequisites
- Node.js 20+ or Bun
- A Supabase project (test or production)
- Paystack test-mode keys
- A Cloudinary account

### Install & run
```bash
bun install
bun run dev          # http://localhost:3000
```

### Other scripts
```bash
bun run lint         # ESLint
bun run typecheck    # tsc --noEmit
bun run test:unit    # Vitest unit tests
bun run test:e2e     # Playwright browser tests
bun run db:push      # Push Prisma schema (used by auxiliary tooling)
```

### Environment variables
Copy `.env.example` to `.env` and fill in real values. Required variables:

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase anon/publishable key |
| `SUPABASE_SECRET_KEY` | Supabase service-role key (server only) |
| `SUPABASE_DB_PASSWORD` | DB password for the migration runner |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Cloudinary server credentials |
| `PAYSTACK_SECRET_KEY` | Must start with `sk_test_` |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Paystack test public key |
| `NEXT_PUBLIC_SITE_URL` | Deployed site URL (Paystack callback + CSRF) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional — distributed rate limiting |
| `CRON_SECRET` | Optional — protects `/api/cron/*` endpoints |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Optional — transactional email |

See `docs/ENVIRONMENT_SETUP.md` for full details.

---

## Project structure

```
src/
├── app/
│   ├── (public)/            # Marketplace shell — homepage, search, properties, universities
│   ├── (auth)/              # Login, register, forgot/reset password, auth callback
│   ├── (student)/           # Student dashboard
│   ├── (landlord)/          # Landlord dashboard
│   ├── (manager)/           # Property manager dashboard
│   ├── (agent)/             # Agent dashboard
│   ├── (admin)/             # Shared admin shell — verification, support, finance, super-admin
│   ├── api/                 # 122 Route Handlers
│   ├── layout.tsx           # Root layout, providers, fonts, anti-flash theme script
│   ├── globals.css          # NetLodge design system (CSS variables → Tailwind theme)
│   ├── sitemap.ts / robots.ts
│   └── error.tsx / loading.tsx / not-found.tsx
├── components/
│   ├── ui/                  # shadcn/ui primitives
│   ├── shared/              # RoleShell, ThemeToggle, SafeImage, NotificationBell, etc.
│   ├── public/              # SiteHeader, SiteFooter, HeroSearch, PropertyCard, etc.
│   ├── admin/               # Admin-page components, commissions view
│   └── student/, landlord/, manager/, agent/
├── lib/
│   ├── supabase/            # Server + browser clients, 13 service modules (auth, property, booking, payment, finance, NDPA, etc.)
│   ├── cloudinary/          # Signed upload server
│   ├── paystack/            # Server-side Paystack client
│   ├── auth/                # Auth context + permission matrix
│   ├── security/            | Rate limiting, CSRF, timing-safe compare, fraud rules
│   ├── cache/               # Tag-based revalidation helpers
│   ├── notifications/       # Email + SMS + push + in-app bell
│   ├── validators/          # Zod schemas for every form
│   ├── types/               # Domain types (single source of truth)
│   ├── utils/               # format.ts (NGN/kobo), CSV export, receipt PDF, error sanitiser
│   └── i18n/                # Dictionaries + context (English / Pidgin / Yoruba / Igbo / Hausa)
supabase/
├── migrations/              # 87 SQL migrations (0001–0085)
└── config.toml              # Local Supabase CLI config
docs/                        # All project documentation
tests/                       # Vitest unit tests + Playwright e2e tests
scripts/                     # Bootstrap, migration runner, test helpers
vercel.json                  # 5 cron jobs (reconciliation, retention, deletions, saved-searches, commissions)
Dockerfile                   # Multi-stage standalone build
```

---

## Key features

- **Marketplace**: property & rentable-unit listings, university directory, search with URL-synced filters, room comparison, saved searches, reviews & testimonials
- **Bookings**: hold → Paystack init → webhook confirm → move-in/move-out flow, one-active-booking-per-unit invariant, modification engine
- **Payments & finance**: Paystack test-mode integration, payment integrity RPCs, refunds (with approve/reject workflow), payouts (24h holding + two-person approval), commissions, reconciliation, double-entry journal, audit trail
- **Verification**: student KYC (Tier 1 + Tier 2), landlord verification, property & room evidence, verification officer queue with approve/reject/request-info/escalate
- **Support**: ticketing system, customer directory, conversations inbox, knowledge base, escalations, SLA reports
- **Referrals**: referral system for **all users** (not just agents) — click tracking, commission engine, payout scheduling
- **Notifications**: in-app bell, email (Resend), SMS, web push — per-user preferences
- **NDPA compliance**: consent registry, DSAR workflow, account deletion with retention enforcement, audit logging
- **8 roles**: student, landlord, agent, manager, verification_officer, support_staff, finance_admin, super_admin — each with deny-by-default permission matrix
- **i18n**: English + Nigerian languages (Pidgin, Yoruba, Igbo, Hausa)

---

## Fee structure

| Fee | Rate | Notes |
|-----|------|-------|
| Student service fee | 5.5% | Added to booking total |
| Agent fee | 10% | Of booking subtotal, paid via commission engine |
| Legal fee | Landlord-set | One-time, charged at booking |
| Caution fee | Landlord-set | One-time, **refundable** at move-out |
| Landlord service fee | TBD | Configurable in admin finance settings |
| Payout holding | 24 hours | Cool-off before auto-settlement |

---

## Testing

```bash
bun run test:unit          # Vitest — 113 unit tests (permissions, schema integrity, format, finance remediation)
bun run test:e2e           # Playwright — 148 browser tests (homepage, discovery, auth, booking flow)
bun run test               # Run both suites
```

See `docs/CONTRIBUTING.md` for testing requirements for new PRs.

---

## Deployment

NetLodge deploys to **Vercel** (primary) or any container platform via the included `Dockerfile` (multi-stage, standalone output, non-root user, health check).

- `vercel.json` registers 5 daily cron jobs
- `next.config.ts` sets security headers (HSTS, X-Frame-Options DENY, nosniff, referrer-policy)
- Standalone output for minimal image size

See `docs/DEPLOYMENT_GUIDE.md` for the complete deployment walk-through.

---

## Documentation

| Document | Purpose |
|----------|---------|
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | System design, ACID transactions, caching, indexing, rate limits |
| [`docs/USER_STORIES.md`](./docs/USER_STORIES.md) | 20+ stories across all 8 roles |
| [`docs/FUNCTIONAL_REQUIREMENTS.md`](./docs/FUNCTIONAL_REQUIREMENTS.md) | Per-domain functional spec |
| [`docs/NON_FUNCTIONAL_REQUIREMENTS.md`](./docs/NON_FUNCTIONAL_REQUIREMENTS.md) | Performance, security, NDPA |
| [`docs/ENVIRONMENT_SETUP.md`](./docs/ENVIRONMENT_SETUP.md) | Local dev + third-party setup |
| [`docs/DEPLOYMENT_GUIDE.md`](./docs/DEPLOYMENT_GUIDE.md) | Vercel + Docker deployment |
| [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) | Code style, branches, PR process |
| [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Detailed post-launch operational guide |
| [`docs/PRODUCTION_READINESS_CHECKLIST.md`](./docs/PRODUCTION_READINESS_CHECKLIST.md) | Pre-launch checklist |
| [`docs/archive/`](./docs/archive/) | Historical phase reports, audits, runbooks |

---

## License

© NetLodge Technologies Ltd. All rights reserved.
