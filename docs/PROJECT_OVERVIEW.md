# NetLodge — Project Overview

**Repository:** `/home/z/my-project`
**Stack:** Next.js 16 (App Router), TypeScript 5, Tailwind CSS 4, shadcn/ui, Supabase, Cloudinary, Paystack
**Deployment:** Vercel (with Docker multi-stage build for self-hosting)
**Status:** Production-ready against the test Supabase project; pending Paystack live-mode approval and final external configuration.

---

## 1. What NetLodge Is

NetLodge is a Nigerian student accommodation marketplace that lets students discover, compare, and book **individual rentable units** (rooms, self-contain units, bed spaces, apartments) around Nigerian universities — not just the building. Landlords list verified properties, organise hundreds of rooms by floor, manage bookings, and receive payouts. Property managers operate assigned properties; agents manage enquiries and referrals.

The product is built around the principle that **the bookable entity is the rentable unit, not the building**. A two-bedroom apartment rented as one unit is modelled as a single `rentable_units` row with `unit_type = 'apartment'`, not as two separately bookable rooms.

## 2. The Problem It Solves

Nigerian students searching for off-campus accommodation face three structural problems:

1. **Trust deficit** — Listings on generic classifieds are unverified, photographs are stale or fake, and exact room addresses are only revealed after a physical visit.
2. **Discovery friction** — There is no central index of accommodation by university and neighbourhood. Students rely on WhatsApp groups and brokers.
3. **Payment risk** — Cash handovers to "agents" are the dominant payment method, leading to fraud and double-booking. Landlords have no auditable payout trail.

NetLodge closes all three gaps: every published property is `verified` by a verification officer before it appears in search; every unit carries geo-coordinates, facilities, and real photos uploaded to Cloudinary; every booking flows through Paystack with webhook-confirmed payment and a `ledger_entries` audit trail.

## 3. Objectives

- Provide a verified, searchable inventory of student accommodation around every Nigerian university.
- Make booking a specific room as safe as booking a hotel — with holds, payment confirmation, and refunds.
- Provide role-appropriate dashboards for every stakeholder (student, landlord, manager, agent, and four administrative roles).
- Operate a defensible financial pipeline: server-authoritative pricing, immutable ledger, two-person payout approval, and dual-entry journal postings.
- Comply with the Nigeria Data Protection Act (NDPA) — consent registry, DSAR workflow, right to erasure, retention policies.

## 4. Target Users

| Role | Route group | Pages | Purpose |
|------|-------------|-------|---------|
| Anonymous visitor | `(public)` | 15 | Browse marketplace, compare rooms, read legal pages |
| Student | `(student)` | 17 | Search, save, book, pay, manage tenancy |
| Landlord | `(landlord)` | 27 | List properties, manage rooms/bookings, receive payouts |
| Property manager | `(manager)` | 11 | Operate assigned properties on behalf of landlords |
| Agent | `(agent)` | 10 | Manage enquiries, track referrals, earn commissions |
| Verification officer | `(admin)/verification/*` | (subset of 75) | Review KYC, property, and room evidence |
| Support staff | `(admin)/support/*` | (subset of 75) | Handle tickets, escalations, knowledge base |
| Finance admin | `(admin)/finance/*` | (subset of 75) | Manage payments, refunds, payouts, reconciliation, disputes |
| Super admin | `(admin)/*` | (subset of 75) | Platform-wide oversight, users, roles, settings, audit |

Total: **160 pages** across 7 route groups.

## 5. Main Capabilities

- **Marketplace:** university- and neighbourhood-scoped search, property detail pages with tabs, room detail pages with booking initiators.
- **Booking pipeline:** create → hold (15 min) → Paystack initialise → webhook confirm → landlord confirm → check-in/out, with booking modifications and renewal grace periods.
- **Payments:** Paystack test-mode integration with webhook signature verification, idempotent `confirm_payment` RPC, refunds with two-person review, payouts with two-person approval above ₦1,000,000.
- **Verification:** KYC (student), landlord identity/business, property listing, and room evidence queues with case assignment, escalation, and inspection reports.
- **Support:** ticketing with attachments, internal notes, escalations, knowledge base, customer directory.
- **Finance:** double-entry journal (`journal_entries`, `journal_lines`), commission engine, reconciliation against Paystack, dispute state machine, fee configuration aligned to a 6-fee official policy.
- **Referral system:** universal (all users get a `referral_code`), with commission earnings limited to users holding the `agent` role.
- **Notifications:** in-app, email (Resend), SMS (Termii scaffold), and web push — driven by a centralised `notify()` service that respects per-user preferences.
- **Security & NDPA:** RLS on every application table, 6-stage security audit complete, consent registry, DSAR workflow, 14-day account-deletion cooling-off, retention cron.
- **Admin dashboards:** 75 admin pages across 4 administrative roles with shared `/admin` prefix.

## 6. Current Maturity

The platform is **production-ready at the code level** against the test Supabase project (`mmepornkpjfuvsmbzrlg`). The production Supabase project (`psmjjypiulliudepiurx`) is provisioned but not yet cut over. Paystack is in test mode (`sk_test_*`); live-mode approval is pending.

Quality evidence:

- **113 unit tests passing** (Vitest, `tests/unit/`).
- **148 browser tests passing** (Playwright specs in `tests/e2e/` plus role-based deep-browser scripts in `scripts/`).
- **6-stage security audit complete** — Authentication, Authorization, Input Validation, API Security, Data Protection & Privacy, Infrastructure & Dependencies.
- **87 SQL migrations**, **77 tables**, **95 SECURITY DEFINER RPCs**, all idempotent and tracked in `netlodge_internal._migrations`.
- **122 API routes**, all gated by `securityCheck` (rate limiting + CSRF origin validation).
- **5 Vercel cron jobs** registered in `vercel.json`: reconciliation, retention, process-deletions, saved-searches, process-agent-commissions.
- Docker multi-stage build with non-root `nextjs` user and `/api/health` healthcheck.

The remaining gap to public launch is **external configuration**, not code: Paystack live keys, Termii SMS account, VAPID keys for web push, KYC provider account, and Sentry.
