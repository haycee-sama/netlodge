# NetLodge — Vercel Deployment Guide

## Prerequisites
- Vercel account (Hobby plan works — all crons are daily)
- GitHub repo connected: `haycee-sama/netlodge`
- Branch: `rebuild/phase-2-db-reset`
- TEST Supabase project: `mmepornkpjfuvsmbzrlg`

## Step 1: Import Project on Vercel
1. Go to https://vercel.com/new
2. Import the `haycee-sama/netlodge` repository
3. Select branch `rebuild/phase-2-db-reset`
4. Framework: Next.js (auto-detected)
5. Build command: `next build` (auto-detected)
6. Install command: `bun install` or `npm install`

## Step 2: Set Environment Variables
Add ALL of these in Vercel → Project → Settings → Environment Variables.
Set them for **Preview** AND **Production** environments.

### Required (copy values from your .env.local)
```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY
DATABASE_URL
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
CLOUDINARY_CLOUD_NAME
CLOUDINARY_API_KEY
CLOUDINARY_API_SECRET
PAYSTACK_SECRET_KEY
NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY
PAYOUTS_ENABLED=false
UPSTASH_REDIS_REST_URL
UPSTASH_REDIS_REST_TOKEN
WORKER_SECRET
CRON_SECRET
NEXT_PUBLIC_SITE_URL
```

### Optional (for email delivery)
```
RESEND_API_KEY=<your real Resend API key>
```

## Step 3: Configure Supabase Auth Redirect URLs
In Supabase Dashboard → Authentication → URL Configuration:
1. Add Site URL: `https://your-project.vercel.app`
2. Add Redirect URLs:
   - `https://your-project.vercel.app/**`
   - `https://your-project-*.vercel.app/**` (for preview deployments)

## Step 4: Deploy
Click "Deploy" on Vercel. The build should succeed.

## Step 5: Verify
After deployment:
1. Visit the preview URL — homepage should load
2. Try `/api/v1/me` — should return 401 (unauthenticated, correct)
3. Try `/api/public/properties` — should return property data
4. Try registering a new account
5. Try logging in and accessing a dashboard

## Cron Jobs (Vercel Hobby Plan)
All 9 cron jobs are configured with daily schedules (once per day max on Hobby):
- 02:00 UTC — reconciliation
- 05:00 UTC — retention
- 05:30 UTC — process deletions
- 06:00 UTC — saved searches
- 07:00 UTC — agent commissions
- 08:00 UTC — security drift
- 09:00 UTC — notification worker (delivers pending notifications once daily)
- 10:00 UTC — config activation (activates scheduled config changes)
- 11:00 UTC — risk scan (auto-detects risk indicators)

Note: On Hobby plan, notifications will be delivered once per day (09:00 UTC)
instead of every 5 minutes. Upgrade to Pro for sub-daily cron frequency.

## Important Notes
- PAYOUTS_ENABLED must remain `false` until Paystack TEST checkout is verified
- The TEST Supabase project is used — PROD is never touched
- All secrets must be set in Vercel env vars — never committed to the repo
