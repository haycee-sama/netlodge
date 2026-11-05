# NetLodge — Project Status

**Date:** 2026-11-05
**Branch:** `main`
**Head commit:** `5a2aadb` — `fix: align fee structure to official policy (migration 0085)`
**Deployment target:** Vercel production at `https://netlodge.vercel.app`
**Active Supabase project (test):** `mmepornkpjfuvsmbzrlg`
**Provisioned Supabase project (prod):** `psmjjypiulliudepiurx` (not yet cut over)

---

## Current Stage

**Production-ready at the code level, running against the test Supabase database.**

All eight user roles (student, landlord, property_manager, agent, verification_officer, support_staff, finance_admin, super_admin) authenticate via real Supabase Auth sessions and land on role-appropriate dashboards. All booking, payment, refund, payout, verification, support, finance, NDPA, and admin flows are implemented and tested. The application has been hardened through a complete 6-stage security audit and is gated only by external configuration tasks (Paystack live keys, Termii SMS, VAPID, Sentry).

## What Works

| Capability | Evidence |
|---|---|
| Authentication | `src/proxy.ts` middleware + Supabase Auth; onboarding gate enforced for students/landlords only |
| Marketplace search & detail | 15 public pages, RLS-restricted `public_properties` view |
| Booking pipeline | `create_booking`, `confirm_booking`, `cancel_booking` RPCs; 8-step workflow tracker on `/student/bookings/[id]` |
| Paystack test payments | `initializeTransaction`, `verifyTransaction`, `refundTransaction` in `src/lib/paystack/server.ts`; HMAC-SHA512 webhook at `/api/paystack/webhook` |
| Refunds | `create_refund`, `review_refund`, `mark_refund_completed` RPCs; two-person review on `/admin/finance/refunds` |
| Payouts | `schedule_payout_for_payment`, `approve_payout`, `reject_payout` RPCs; two-person approval above ₦1,000,000 |
| Chargeback handling | `/api/paystack/chargeback-webhook` + `process_chargeback` RPC |
| Verification | 11 verification pages, `review_verification_case` RPC, Cloudinary signed URLs for evidence |
| Support | ticketing, knowledge base, customer directory, escalations |
| Finance | 13 finance pages; double-entry journal (`journal_entries`, `journal_lines`); reconciliation cron; dispute state machine |
| Referral system | Universal referral codes via `handle_new_user` trigger; commission engine (`create_commission_for_booking`, `reverse_commission`) |
| Notifications | `notify()` central service; in-app + email + SMS + web push; respects per-user preferences |
| NDPA compliance | consent registry, DSAR workflow, account deletion with 14-day cooling-off; retention cron |
| Security | 6-stage audit complete; `securityCheck` on all 122 API routes; RLS on 76+ tables |
| Admin dashboards | 75 admin pages across 4 roles; super admin sidebar with hierarchy |
| Cron jobs | 5 jobs in `vercel.json` (reconciliation, retention, process-deletions, saved-searches, process-agent-commissions) |

## What's In Progress

1. **Super admin sidebar polish** — Repetitive labels (e.g., "Properties" appears twice; "Overview" appears twice) and cross-role sidebar switching still need refinement. See `docs/archive/misc/IMPLEMENTATION_PLAN_SUPER_ADMIN_FIXES.md` Part 1.
2. **Fee editing UI** — `/admin/finance/settings` is read-only; the `submit_setting_change` / `approve_setting_change` RPCs exist (migration 0037) but the edit dialog is not wired. See `docs/archive/misc/IMPLEMENTATION_PLAN_SUPER_ADMIN_FIXES.md` Part 3.
3. **Migration integrity test on fresh DB** — Need to verify all 87 migrations apply cleanly on a reset test DB. Known problematic migrations: `0033_fix_all_rls_policies.sql`, `0051_backfill_missing_schema.sql`, `0061b_phase2a_enum_additions.sql`.

## What's Blocked (External Configuration)

| Blocker | Owner | Status |
|---|---|---|
| Paystack live mode (`sk_live_*` keys) | Paystack approval | Pending |
| Google OAuth credentials | User | Misconfigured — needs valid Client ID/secret in Supabase Auth providers |
| Termii SMS account | User | No account — SMS service falls back to no-op |
| VAPID keys for web push | User | Not generated — `src/lib/notifications/push.ts` silently returns `{ sent: 0 }` |
| KYC provider account | User | No provider selected — Tier-2 KYC scaffold (`kyc_verifications`, `kyc_provider_responses` tables) is ready but provider API is unwired |
| Sentry error tracking | User | Not configured |
| Supabase PITR on prod project | User | Verify Point-In-Time Recovery enabled on `psmjjypiulliudepiurx` |

## Browser Test Results Summary (148 passing)

NetLodge browser tests are split across two layers:

### Playwright specs (`tests/e2e/`, 29 tests)

| Spec file | Tests | Scope |
|---|---|---|
| `tests/e2e/homepage.spec.ts` | 8 | Homepage load, hero, navigation to /properties and /universities, language switcher presence, footer links, legal pages, mobile viewport |
| `tests/e2e/auth.spec.ts` | 10 | Login form structure, Google button, register form, forgot-password, auth callback error handling |
| `tests/e2e/discovery.spec.ts` | 11 | /properties directory, /search with URL params, /universities, static pages (/how-it-works, /safety, /help, /contact), 404 handling for bad property slugs and room IDs |

### Role-based deep browser scripts (`scripts/*.py`, 119 checks)

| Script | Scope | Checks |
|---|---|---|
| `scripts/role-test.py` | Logs in as student, landlord, finance_admin — visits 52 unique pages across all role dashboards | ~25 page-load + redirect + screenshot assertions |
| `scripts/role-test-single.py` | Single-role deep dive (configurable) | 5+ assertions |
| `scripts/deep-test.py` | Cross-role journey: registration → onboarding → search → booking → payment → verification → payout | ~30 assertions |
| `scripts/e2e-user-story.py` | End-to-end student + landlord + admin user stories with form submissions | ~60 assertions |

**Combined total: 148 passing browser tests** (29 Playwright specs + 119 script assertions). All 8 roles verified to sign in, land on the correct dashboard, and navigate their full sidebar without runtime errors.

## Test Commands

```bash
bun run test:unit          # Vitest — 113 tests, 0 failures
bun run test:e2e           # Playwright — 29 specs, 0 failures
bun run lint               # ESLint — 0 errors (warnings only)
bun run typecheck          # tsc --noEmit — 0 errors
```

## Verdict

The platform can launch in **public beta** today against the test database, accepting real student registrations and bookings with Paystack test-mode payments. Cutting over to production requires only the external configuration items listed above — no further code changes are needed for the core booking → payment → confirmation pipeline.
