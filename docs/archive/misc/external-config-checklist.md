# NetLodge — External Configuration Checklist

**Last updated:** 2026-11-03
**Owner:** Product Engineering Team

Each item below must be configured externally (not via code) before commercial launch.

---

## 1. Paystack Live Mode

| Field | Value |
|---|---|
| **What** | Switch from test to live Paystack keys; configure live webhook secret |
| **Where** | Paystack Dashboard → Settings → API Keys & Webhooks; Vercel env vars |
| **Owner** | Collins (founder) |
| **Verified when** | A real charge appears in Paystack dashboard; webhook delivers to production URL |
| **Status** | ⏳ Pending — apply for live mode approval |

## 2. Google OAuth Credentials

| Field | Value |
|---|---|
| **What** | Create OAuth Client ID in Google Cloud Console with app name "NetLodge" + logo; paste into Supabase Dashboard |
| **Where** | Google Cloud Console → APIs & Services → Credentials; Supabase Dashboard → Authentication → Providers → Google |
| **Owner** | Collins |
| **Verified when** | Consent screen shows "to continue to NetLodge" (not Supabase project URL) |
| **Status** | ⏳ Pending — credentials exist but misconfigured for the active Supabase project |

## 3. Termii SMS Gateway

| Field | Value |
|---|---|
| **What** | Create Termii account, get API key, register sender ID |
| **Where** | https://termii.com/dashboard |
| **Owner** | Collins |
| **Verified when** | SMS sent via /api/notifications/sms/send arrives on a Nigerian phone |
| **Status** | ⏳ Pending — env var TERMII_API_KEY not set |

## 4. VAPID Keys (Web Push)

| Field | Value |
|---|---|
| **What** | Generate VAPID key pair for web push notifications |
| **Where** | Run `npx web-push generate-vapid-keys`; set env vars in Vercel |
| **Owner** | Engineering |
| **Verified when** | Push notification delivered to a subscribed browser |
| **Status** | ⏳ Pending — NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY not set |

## 5. KYC Provider (VerifyMe / Youverify)

| Field | Value |
|---|---|
| **What** | Sign up for VerifyMe or Youverify, get API key for NIN verification |
| **Where** | https://verifyme.ng or https://youverify.co |
| **Owner** | Collins |
| **Verified when** | Tier 2 verification auto-approves with provider response stored in kyc_provider_responses |
| **Status** | ⏳ Pending — no provider account; schema + service scaffold ready |

## 6. Sentry (Error Tracking)

| Field | Value |
|---|---|
| **What** | Create Sentry project, get DSN, wire into app |
| **Where** | https://sentry.io |
| **Owner** | Engineering |
| **Verified when** | Errors appear in Sentry dashboard |
| **Status** | ⏳ Pending — not configured |

## 7. Google Analytics 4

| Field | Value |
|---|---|
| **What** | GA4 measurement ID already in env (G-E93SQSG30T); verify data flowing |
| **Where** | Google Analytics dashboard |
| **Owner** | Collins |
| **Verified when** | Real-time visitors show in GA4 dashboard |
| **Status** | ⏳ Configured — verify data is flowing |

## 8. Production Domain + DNS + SSL

| Field | Value |
|---|---|
| **What** | netlodge.com.ng DNS pointing to Vercel; SSL certificate active |
| **Where** | Domain registrar + Vercel dashboard |
| **Owner** | Collins |
| **Verified when** | https://netlodge.com.ng loads with valid SSL |
| **Status** | ✅ Active — netlodge.vercel.app works; custom domain pending |

## 9. Supabase PITR Backups

| Field | Value |
|---|---|
| **What** | Enable Point-in-Time Recovery on production Supabase project |
| **Where** | Supabase Dashboard → Database → Backups |
| **Owner** | Engineering |
| **Verified when** | PITR status shows "Enabled" in Supabase dashboard |
| **Status** | ⏳ Pending — verify on production project |

## 10. Environment Variables (Vercel Production)

| Field | Value |
|---|---|
| **What** | All env vars present in Vercel production environment |
| **Where** | Vercel → Project → Settings → Environment Variables |
| **Owner** | Engineering |
| **Verified when** | All variables listed in docs/env-vars.md are present with correct values |
| **Status** | ⏳ Partial — some vars (TERMII, VAPID, live Paystack keys) not yet set |

---

## Required Upstash Cron Jobs

| Endpoint | Schedule | Purpose |
|---|---|---|
| `/api/cron/expire-holds` | Every 5 minutes | Expire booking holds past 30 min |
| `/api/cron/process-deletions` | Daily at 3 AM UTC | Process account deletion requests past cooling-off |
| `/api/cron/retention` | Daily at 2 AM UTC | Data retention policy enforcement |
| `/api/cron/process-agent-commissions` | 1st of each month | Process accumulated agent commissions |
| `/api/cron/saved-searches` | Daily at 9 AM WAT | Send saved search digest emails (TODO: build endpoint) |

All cron endpoints require header: `{"x-cron-secret": "<CRON_SECRET>"}`.
