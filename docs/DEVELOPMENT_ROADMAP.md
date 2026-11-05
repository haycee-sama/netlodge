# NetLodge — Development Roadmap

**Last updated:** 2026-11-05
**Current head commit:** `5a2aadb` — `fix: align fee structure to official policy (migration 0085)`

---

## Completed Work

NetLodge is feature-complete at the code level. The following major workstreams are done:

- **Marketplace:** 15 public pages, 17 student pages, 27 landlord pages, 11 manager pages, 10 agent pages
- **Booking pipeline:** create → hold → Paystack → webhook confirm → landlord confirm → check-in/out (with modifications, renewal grace, cancellation refund policy)
- **Payments:** Paystack test-mode end-to-end, refunds with two-person review, payouts with two-person approval above ₦1M, chargeback handling
- **Verification:** Student KYC (Tier 1), landlord identity/business, property listing, room evidence — all with VO review queue
- **Support:** ticketing with attachments, knowledge base, customer directory, conversations, escalations
- **Finance:** double-entry journal, commission engine, reconciliation, dispute state machine, audit trail, 13 finance admin pages
- **Referral system:** universal referral codes (all users), commission earnings (agents only)
- **Notifications:** centralised `notify()` service, in-app + email + SMS + push, 11 trigger points, per-user preferences
- **Security:** 6-stage audit complete, RLS on all tables, `securityCheck` on all 122 API routes, brute-force lockout, fraud rules
- **NDPA:** consent registry, DSAR workflow, account deletion with 14-day cooling-off, retention cron
- **Admin dashboards:** 75 admin pages across verification_officer, support_staff, finance_admin, super_admin
- **i18n:** 4 locales (en, ig, yo, ha)
- **Tests:** 113 unit tests (Vitest), 148 browser tests (Playwright + role-based scripts), all passing
- **Infrastructure:** Docker multi-stage non-root, 5 Vercel cron jobs, security headers, CSP

## Immediate Next Steps (1-2 weeks)

These items are tracked in `docs/archive/misc/IMPLEMENTATION_PLAN_SUPER_ADMIN_FIXES.md`:

### 1. Super admin sidebar fixes

- **1A. Fix repetitive naming:** "Properties" appears twice, "Overview" appears twice, "Escalations" appears twice. Rename to disambiguate (e.g., "Property reviews", "Analytics overview", "Verification escalations", "Support escalations").
- **1B. Fix cross-role sidebar switching:** When a super_admin visits `/admin/finance/*`, the layout currently switches to the finance_admin RoleShell. Fix: when the authenticated user is `super_admin`, ALWAYS render the super_admin RoleShell regardless of path. Single-file change in `src/app/(admin)/layout.tsx`.
- **1C. Add a platform-wide escalations page:** Create `/admin/escalations` aggregating dispute escalations, verification escalations, support ticket escalations, fraud signals (critical), login alerts (critical). Add to super_admin sidebar under "Trust & security".

**Files to change:** `src/app/(admin)/layout.tsx`, `src/components/shared/role-shell.tsx`, new `src/app/(admin)/admin/escalations/page.tsx`.

### 2. Fee editing UI

- `/admin/finance/settings` is currently read-only.
- The `submit_setting_change` + `approve_setting_change` + `reject_setting_change` RPCs exist (migration `0037_platform_settings_changes.sql`).
- Add an "Edit" button next to each fee setting that opens a dialog to submit a new value via the changes workflow.
- Group fees clearly in the UI: Student fees (service fee 5.5%, agent fee 10%), Platform commission (default 5.5%), Landlord fees (payout fee, payout delay), Agent commission settings (rate, cooling-off, threshold).
- Migration `0085` already consolidated the fee keys.

**Files to change:** `src/app/(admin)/admin/finance/settings/page.tsx`, possibly a new dialog component.

### 3. Migration integrity test on fresh DB

- Reset test Supabase project (`mmepornkpjfuvsmbzrlg`) to a clean state.
- Run all 87 migrations sequentially via `scripts/apply-migrations.ts`.
- Capture all errors and fix each one. Known problematic migrations: `0033_fix_all_rls_policies.sql`, `0051_backfill_missing_schema.sql`, `0061b_phase2a_enum_additions.sql`.
- Verify final state — table count, RLS policies, RPCs, functions all match expected.
- Add `NOTIFY pgrst, 'reload schema';` to migrations missing it.
- Document any order-dependent migrations.

**Files to change:** `scripts/apply-migrations.ts` (if needed), individual migration files for fixes.

### 4. Close known security findings (Low severity)

- **SEC-LOW-001:** Add role check for private buckets in `src/app/api/uploads/signed-url/route.ts` — require `verification_officer`, `support_staff`, `finance_admin`, or `super_admin` role for `verification-evidence` and `ticket-attachments` buckets.
- **SEC-LOW-002:** Remove hardcoded "32 days ago" in `src/components/admin/admin-profile-settings.tsx:114` or fetch from auth metadata.
- **SEC-LOW-003:** Remove unused Unsplash domains from `next.config.ts:17-18`.

## Short-Term (1-3 months)

### 1. Production deployment cut-over

- Apply all 87 migrations to the production Supabase project (`psmjjypiulliudepiurx`).
- Configure Supabase Auth: Site URL, Redirect URLs, email confirmations.
- Set Vercel environment variables for Production environment.
- Configure Paystack webhook URL on production domain.
- Configure Cloudinary env vars on Vercel.
- Verify `/api/health` returns `status: "ok"` on production.
- Run post-deployment verification checklist (`docs/DEPLOYMENT.md` §5).

### 2. Paystack live keys

- Obtain Paystack business approval for live mode.
- Switch `PAYSTACK_SECRET_KEY` from `sk_test_*` to `sk_live_*`.
- Update `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` from `pk_test_*` to `pk_live_*`.
- The `refundTransaction` function in `src/lib/paystack/server.ts` currently refuses to call the live API — remove this guard after explicit approval.
- Update Paystack webhook URL to production domain.
- Subscribe to `refund.processed` webhook event.

### 3. External integrations

| Integration | Owner | Action |
|---|---|---|
| Google OAuth | User | Fix credentials in Supabase Auth providers |
| Termii SMS | User | Create account, set `TERMII_API_KEY` + `TERMII_SENDER_ID` |
| VAPID keys for web push | User | Generate with `npx web-push generate-vapid-keys`, set `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` |
| KYC provider | User | Select provider (e.g., Smile Identity, VerifyMe), wire `record_kyc_response` calls |
| Sentry | User | Create project, set `SENTRY_DSN`, add Sentry SDK |
| Supabase PITR | User | Verify Point-In-Time Recovery enabled on production project |
| Upstash Redis | User | Create database, set `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` for distributed rate limiting |

### 4. MFA for admin roles

- Wire Supabase Auth MFA enrollment flow to `src/components/shared/two-factor-card.tsx`.
- Enforce MFA for `super_admin`, `finance_admin`, `verification_officer`, `support_staff` roles.
- Add recovery codes flow.
- Add MFA challenge to settings changes (already required by `submit_setting_change` RPC).

### 5. Polish items

- Transactions CSV export on admin finance pages
- User detail bookings panel inside `/admin/support/customers/[userId]`
- Facility chip ARIA labels
- Saved searches digest email
- Security center failed-logins tile
- Email template localization (ig, yo, ha) — 6 templates × 3 languages
- Custom report builder for finance admin
- Room comparison frontend page

## Long-Term (3-12 months)

### 1. Mobile apps

- React Native or Expo app for students (search, book, pay, manage tenancy)
- Native landlord app (manage properties, approve bookings)
- Push notifications via native APNs/FCM

### 2. Multi-language expansion

- Add Yoruba, Igbo, Hausa as first-class UI languages (dictionaries already exist in `src/lib/i18n/dictionaries.ts`)
- Translate email templates
- Translate SMS templates
- Localize payment receipts

### 3. Advanced analytics

- Cohort retention analytics (requires events data accumulation)
- Geographic heatmap (requires geo-coordinates on all properties)
- API analytics middleware (per-endpoint metrics)
- Saved reports with scheduled email delivery

### 4. Operational automation

- Supabase Queue or Redis Streams for asynchronous email/reconciliation/image processing
- Image optimization pipeline (Cloudinary transformations on upload)
- Sitemap regeneration on property publish/unpublish

### 5. Trust & safety hardening

- Suspicious login detection rules engine (extending R1–R4)
- Fraud detection rules tuning based on real traffic patterns
- Two-factor authentication for high-value bookings
- Identity verification for landlords above a portfolio size threshold

### 6. Marketplace expansion

- Multi-city rollout (Lagos, Abuja, Port Harcourt, Ibadan)
- University partnership program
- Landlord onboarding concierge
- Student verification partnerships with university student affairs offices

## Definition of Done

A feature is considered complete when:
1. Code is merged to `main` with a descriptive commit message
2. Database migration (if any) is applied to test DB and verified
3. API route (if any) has `securityCheck` and proper role checks
4. Frontend page (if any) is responsive (375px, 768px, 1920px) and has loading/error states
5. Unit test or integration test covers the critical path
6. i18n strings added to all 4 locales (en, ig, yo, ha)
7. Documentation updated (this folder + `docs/archive/` for detailed reports)
8. No new ESLint errors introduced
9. No new TypeScript errors introduced
10. Manual smoke test passed on the dev server
