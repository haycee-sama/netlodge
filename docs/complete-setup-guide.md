# NetLodge — Complete Setup Guide

## Supabase, Vercel, GitHub Actions, cron-job.org, and Paystack

This guide covers every configuration step needed to deploy NetLodge to
a live Vercel Preview URL with working authentication, cron jobs, payment
integration, and email delivery.

---

## 1. SUPABASE SETUP

### 1.1 Project Reference

Your TEST Supabase project:
- **Project ref**: `mmepornkpjfuvsmbzrlg`
- **URL**: `https://mmepornkpjfuvsmbzrlg.supabase.co`
- **Region**: EU West 2 (London)
- **Database**: PostgreSQL via pooler `aws-0-eu-west-2.pooler.supabase.com`

This is the TEST project. Never use PROD credentials.

### 1.2 Authentication Configuration

Go to: **Supabase Dashboard → Authentication → URL Configuration**

#### Site URL
Set this to your Vercel Preview URL after deployment:
```
https://your-project-name.vercel.app
```
(Replace with your actual Vercel URL once deployed)

#### Redirect URLs
Add ALL of these (one per line):
```
https://your-project-name.vercel.app/**
https://your-project-name-*.vercel.app/**
http://localhost:3000/**
```

The `**` wildcard allows Supabase to redirect to any path after auth.

#### How redirects work in the code

| Action | Code path | Redirect destination |
|--------|-----------|---------------------|
| Email verification (after registration) | Supabase sends email with link → user clicks → redirected to Site URL | User lands on homepage or `/login` |
| Password reset | `resetPasswordForEmail()` sends email with link containing `redirectTo=/callback?next=/reset-password` | User lands on `/reset-password` page |
| OAuth (Google, if enabled) | Redirects to `/callback` → exchanges code → redirects to role dashboard | User lands on their dashboard |
| Auth callback handler | `/callback` page processes the auth code/token from URL | Redirects to role dashboard or login |

The callback page at `src/app/(auth)/callback/page.tsx` handles:
- Email verification completion
- Password reset callback (`?type=recovery` → redirects to `/reset-password`)
- OAuth callback (redirects to role dashboard)

### 1.3 Email Templates

Go to: **Supabase Dashboard → Authentication → Email Templates**

#### Confirm signup template
The default Supabase template works. The `{{ .ConfirmationURL }}` variable
will contain a link that redirects back to your Site URL after email
verification.

#### Reset password template
The default template works. The `{{ .ConfirmationURL }}` will contain
a link that redirects to `/callback?next=/reset-password` which then
redirects to `/reset-password`.

#### Magic Link template (if enabled)
Same pattern — the link redirects to `/callback`.

### 1.4 Auth Providers

Go to: **Supabase Dashboard → Authentication → Providers**

#### Email provider
- **Enabled**: Yes (default)
- **Confirm email**: Yes (recommended — users must verify before login)
- **Double confirm email changes**: Yes (recommended)

#### Google OAuth (optional)
If you want Google login:
1. Enable Google provider
2. Create OAuth credentials in Google Cloud Console
3. Set authorized redirect URI to: `https://mmepornkpjfuvsmbzrlg.supabase.co/auth/v1/callback`
4. Add Client ID and Client Secret in Supabase

#### Phone/SMS
- **Not configured** — phone verification is deferred
- Can be enabled later with Termii or Twilio

### 1.5 Database Connection

The app connects via the pooler (PgBouncer):
```
postgresql://postgres.mmepornkpjfuvsmbzrlg:<password>@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?pgbouncer=true
```

**DB Password**: Your Supabase database password (set when project was created)

### 1.6 API Keys

Go to: **Supabase Dashboard → Settings → API**

| Key name in code | Where to find it |
|------------------|------------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL (top of API page) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | "anon public" key |
| `SUPABASE_SECRET_KEY` | "service_role" key (keep secret!) |

### 1.7 Storage Buckets

Go to: **Supabase Dashboard → Storage**

The following buckets already exist:
| Bucket | Public | Purpose |
|--------|--------|---------|
| `property-images` | Yes | Marketplace listing photos |
| `room-photos` | Yes | Room interior photos |
| `ticket-attachments` | No | Support ticket attachments |
| `verification-evidence` | No | KYC documents |

No additional storage configuration needed.

---

## 2. VERCEL DEPLOYMENT

### 2.1 Create the Project

1. Go to **https://vercel.com/new**
2. Import the GitHub repository: `haycee-sama/netlodge`
3. Configure:
   - **Framework Preset**: Next.js (auto-detected)
   - **Root Directory**: `./` (default)
   - **Build Command**: `next build` (auto-detected)
   - **Install Command**: `bun install` or `npm install` (auto-detected)
   - **Output Directory**: `.next` (auto-detected)
4. **Do NOT deploy yet** — add environment variables first

### 2.2 Environment Variables

Go to: **Vercel Project → Settings → Environment Variables**

Add EACH variable below for **both Preview and Production** environments.

#### Supabase (required)
| Variable | Value source |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Dashboard → Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase Dashboard → Settings → API → anon public key |
| `SUPABASE_SECRET_KEY` | Supabase Dashboard → Settings → API → service_role key |
| `SUPABASE_DB_PASSWORD` | Your Supabase database password |
| `DATABASE_URL` | `postgresql://postgres.mmepornkpjfuvsmbzrlg:<DB_PASSWORD>@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?pgbouncer=true` |

#### Cloudinary (required for images)
| Variable | Value source |
|----------|-------------|
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Cloudinary Dashboard → cloud name |
| `CLOUDINARY_CLOUD_NAME` | Same as above |
| `CLOUDINARY_API_KEY` | Cloudinary Dashboard → API key |
| `CLOUDINARY_API_SECRET` | Cloudinary Dashboard → API secret |

#### Paystack (required for payments — TEST keys only)
| Variable | Value source |
|----------|-------------|
| `PAYSTACK_SECRET_KEY` | Paystack Dashboard → Settings → API → Test Secret Key (starts with `sk_test_`) |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Paystack Dashboard → Settings → API → Test Public Key (starts with `pk_test_`) |
| `PAYOUTS_ENABLED` | `false` (MUST be false until payout readiness verified) |

#### Redis / Rate Limiting (required)
| Variable | Value source |
|----------|-------------|
| `UPSTASH_REDIS_REST_URL` | Upstash Console → Redis → REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Console → Redis → REST Token |

#### Cron / Worker Secrets (required)
| Variable | Value |
|----------|-------|
| `CRON_SECRET` | Generate a random string (e.g., `openssl rand -hex 32`) |
| `WORKER_SECRET` | Same value as `SUPABASE_SECRET_KEY` (or a separate random string) |

#### Email (optional for Preview)
| Variable | Value |
|----------|-------|
| `RESEND_API_KEY` | Get from https://resend.com/api-keys (starts with `re_`). Without this, emails won't send but in-app notifications still work. |

#### Site URL (required)
| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_SITE_URL` | Your Vercel URL (e.g., `https://netlodge.vercel.app`) |

### 2.3 Deploy

After adding all environment variables:
1. Click **Deploy**
2. Wait for the build to complete (~2-3 minutes)
3. Note your Preview URL (e.g., `https://netlodge-xxx.vercel.app`)

### 2.4 Post-Deploy: Update Supabase Auth Redirects

Once you have the Vercel URL, go back to Supabase:

1. **Supabase Dashboard → Authentication → URL Configuration**
2. Update **Site URL** to: `https://your-project-name.vercel.app`
3. Update **Redirect URLs** to include:
   ```
   https://your-project-name.vercel.app/**
   https://your-project-name-*-.vercel.app/**
   ```

### 2.5 Post-Deploy: Update Vercel Env Var

Update `NEXT_PUBLIC_SITE_URL` in Vercel to match your actual deployed URL.

### 2.6 Vercel Cron Jobs (Hobby Plan)

Vercel Hobby supports daily cron jobs only. The `vercel.json` file
contains 6 daily cron entries:

| Cron | Schedule (UTC) | Purpose |
|------|----------------|---------|
| `/api/cron/reconciliation` | 02:00 daily | Financial reconciliation scan |
| `/api/cron/retention` | 05:00 daily | Data retention cleanup |
| `/api/cron/process-deletions` | 05:30 daily | Account deletion scan |
| `/api/cron/saved-searches` | 06:00 daily | Saved search notifications |
| `/api/cron/process-agent-commissions` | 07:00 daily | Commission processing scan |
| `/api/cron/security-drift` | 08:00 daily | Security drift detection |

All cron endpoints authenticate via the `CRON_SECRET` environment variable.

---

## 3. GITHUB ACTIONS (External Cron)

Since Vercel Hobby only supports daily crons, the 3 sub-daily jobs run
via GitHub Actions.

### 3.1 Required GitHub Secrets and Variables

Go to: **GitHub Repo → Settings → Secrets and variables → Actions**

#### Repository Secrets (encrypted)
| Name | Value |
|------|-------|
| `CRON_SECRET` | Same value as the `CRON_SECRET` env var in Vercel |

#### Repository Variables (non-encrypted)
| Name | Value |
|------|-------|
| `VERCEL_PREVIEW_URL` | Your Vercel URL without trailing slash (e.g., `https://netlodge.vercel.app`) |

### 3.2 GitHub Actions Workflows

Three workflow files are already in the repo at `.github/workflows/`:

#### Notification Worker (every 5 minutes)
File: `cron-notification-worker.yml`
- Schedule: `*/5 * * * *`
- Calls: `GET /api/cron/notification-worker`
- Purpose: Delivers pending in-app + email notifications
- This is the most important cron — ensures notifications are delivered promptly

#### Config Activation (every 15 minutes)
File: `cron-config-activate.yml`
- Schedule: `*/15 * * * *`
- Calls: `GET /api/cron/config-activate`
- Purpose: Activates scheduled platform configuration changes

#### Risk Scan (hourly)
File: `cron-risk-scan.yml`
- Schedule: `0 * * * *`
- Calls: `GET /api/cron/risk-scan`
- Purpose: Auto-detects risk indicators (payment failures, amount mismatches)

### 3.3 How They Work

Each workflow:
1. Runs on the schedule defined in the YAML file
2. Makes an HTTP GET request to the Vercel Preview URL
3. Includes the `Authorization: Bearer ${{ secrets.CRON_SECRET }}` header
4. Logs the HTTP status code and response body
5. Fails the workflow if the response is not HTTP 200

You can also trigger any workflow manually via the "Run workflow" button
in GitHub Actions tab.

### 3.4 Monitoring GitHub Actions

Go to: **GitHub Repo → Actions tab**

You'll see:
- Recent workflow runs
- Success/failure status
- Response logs for each run
- Ability to re-run failed workflows

If the notification worker fails:
1. Check if `VERCEL_PREVIEW_URL` variable is set correctly
2. Check if `CRON_SECRET` secret matches Vercel's `CRON_SECRET` env var
3. Check if the Vercel deployment is live
4. Manually trigger the workflow to test

---

## 4. cron-job.org (Alternative External Cron)

If you prefer not to use GitHub Actions, you can use cron-job.org for
free external cron scheduling.

### 4.1 Setup

1. Go to **https://cron-job.org**
2. Create a free account
3. Click "Create Cron Job"

### 4.2 Notification Worker (every 5 minutes)

| Field | Value |
|-------|-------|
| Title | NetLodge Notification Worker |
| URL | `https://your-project.vercel.app/api/cron/notification-worker` |
| Execution | Every 5 minutes |
| Request Method | GET |
| Headers | `Authorization: Bearer YOUR_CRON_SECRET` |

### 4.3 Config Activation (every 15 minutes)

| Field | Value |
|-------|-------|
| Title | NetLodge Config Activation |
| URL | `https://your-project.vercel.app/api/cron/config-activate` |
| Execution | Every 15 minutes |
| Request Method | GET |
| Headers | `Authorization: Bearer YOUR_CRON_SECRET` |

### 4.4 Risk Scan (hourly)

| Field | Value |
|-------|-------|
| Title | NetLodge Risk Scan |
| URL | `https://your-project.vercel.app/api/cron/risk-scan` |
| Execution | Every hour |
| Request Method | GET |
| Headers | `Authorization: Bearer YOUR_CRON_SECRET` |

---

## 5. PAYSTACK SETUP

### 5.1 Paystack Dashboard

Go to: **https://dashboard.paystack.com**

Ensure you are in **TEST mode** (toggle at top right).

### 5.2 API Keys

Go to: **Paystack Dashboard → Settings → API Keys & Webhooks**

| Key | Where it goes |
|-----|---------------|
| Test Secret Key (`sk_test_...`) | Vercel env var: `PAYSTACK_SECRET_KEY` |
| Test Public Key (`pk_test_...`) | Vercel env var: `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` |

### 5.3 Webhook Configuration

Go to: **Paystack Dashboard → Settings → API Keys & Webhooks → Webhooks**

| Field | Value |
|-------|-------|
| Webhook URL | `https://your-project.vercel.app/api/webhooks/paystack` |
| Events to subscribe | `charge.success`, `charge.failed` |

### 5.4 How the webhook works

1. Student pays via Paystack checkout
2. Paystack sends a POST to your webhook URL
3. The webhook handler:
   a. Reads the raw body
   b. Verifies the HMAC-SHA512 signature using `PAYSTACK_SECRET_KEY`
   c. Calls Paystack's `verifyTransaction` API to independently verify
   d. Records the event (idempotent — duplicate events are ignored)
   e. If successful, transitions the booking to "confirmed"
   f. Posts the financial ledger entries

The webhook uses `PAYSTACK_SECRET_KEY` for signature verification —
there is NO separate webhook secret. This is Paystack's standard approach.

### 5.5 Test Cards

Use these Paystack TEST cards for testing:

| Card | Number | Result |
|------|--------|--------|
| Successful | `4084 0840 8408 4081` | Charge succeeds |
| Successful | `5085 0850 8508 5081` | Charge succeeds (Verve) |
| Failed | `4084 0840 8408 4082` | Charge fails |
| PIN required | `5085 0850 8508 5081` | Use PIN `1234` |
| OTP required | `4084 0840 8408 4081` | Use OTP `123456` |

CVV: `123`, Expiry: any future date

---

## 6. CLOUDINARY SETUP

### 6.1 Cloudinary Dashboard

Go to: **https://cloudinary.com/console**

| Variable | Where to find |
|----------|---------------|
| Cloud name | Top right of dashboard |
| API Key | Dashboard → Settings → API Keys |
| API Secret | Dashboard → Settings → API Keys (click "Reveal") |

### 6.2 Upload Preset

For browser-based image uploads, create an unsigned upload preset:
1. Cloudinary Dashboard → Settings → Upload
2. Click "Add upload preset"
3. Name: `netlodge_unsigned`
4. Signing Mode: **Unsigned**
5. Save

The app uses Cloudinary for property images and room photos.

---

## 7. UPSTASH REDIS SETUP

### 7.1 Upstash Console

Go to: **https://console.upstash.com**

| Variable | Where to find |
|----------|---------------|
| REST URL | Redis database → REST API → URL |
| REST Token | Redis database → REST API → Token |

### 7.2 Purpose

Redis is used for:
- Rate limiting (mutation: 10/min, read: 60/min)
- Distributed across all Vercel instances
- Fail-closed for mutations (denies if Redis is unreachable)
- Fail-open for reads (allows if Redis is unreachable)

---

## 8. RESEND EMAIL SETUP (Optional)

### 8.1 Resend Dashboard

Go to: **https://resend.com**

1. Create an account
2. Go to API Keys
3. Create a new API key (starts with `re_`)

### 8.2 Domain Verification

For production email delivery:
1. Add your domain in Resend Dashboard → Domains
2. Add the DNS records Resend provides
3. Wait for verification

For Preview testing, you can use the default `onboarding@resend.dev`
sender (limited to your account email).

### 8.3 How email works in NetLodge

The notification worker:
1. Delivers in-app notification (always)
2. If `RESEND_API_KEY` is set and user hasn't disabled email:
   - Sends an email via Resend
   - Email failure does NOT fail the notification (in-app already delivered)

Without `RESEND_API_KEY`, only in-app notifications work.

---

## 9. COMPLETE ENVIRONMENT VARIABLE CHECKLIST

Here is the complete list. Copy each value from the source listed:

| # | Variable | Source | Required |
|---|----------|--------|----------|
| 1 | `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API | Yes |
| 2 | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Settings → API (anon) | Yes |
| 3 | `SUPABASE_SECRET_KEY` | Supabase → Settings → API (service_role) | Yes |
| 4 | `SUPABASE_DB_PASSWORD` | Your Supabase DB password | Yes |
| 5 | `DATABASE_URL` | Construct from DB password + project ref | Yes |
| 6 | `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Cloudinary Dashboard | Yes |
| 7 | `CLOUDINARY_CLOUD_NAME` | Same as #6 | Yes |
| 8 | `CLOUDINARY_API_KEY` | Cloudinary → Settings → API Keys | Yes |
| 9 | `CLOUDINARY_API_SECRET` | Cloudinary → Settings → API Keys | Yes |
| 10 | `PAYSTACK_SECRET_KEY` | Paystack → Settings → API (test secret) | Yes |
| 11 | `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Paystack → Settings → API (test public) | Yes |
| 12 | `PAYOUTS_ENABLED` | `false` | Yes |
| 13 | `UPSTASH_REDIS_REST_URL` | Upstash → Redis → REST API | Yes |
| 14 | `UPSTASH_REDIS_REST_TOKEN` | Upstash → Redis → REST API | Yes |
| 15 | `CRON_SECRET` | Generate random: `openssl rand -hex 32` | Yes |
| 16 | `WORKER_SECRET` | Same as `SUPABASE_SECRET_KEY` | Yes |
| 17 | `NEXT_PUBLIC_SITE_URL` | Your Vercel URL | Yes |
| 18 | `RESEND_API_KEY` | Resend → API Keys | Optional |

---

## 10. POST-DEPLOYMENT VERIFICATION CHECKLIST

After deploying to Vercel:

### 10.1 Basic checks
- [ ] Homepage loads at `https://your-project.vercel.app`
- [ ] `/api/v1/me` returns 401 (correct — unauthenticated)
- [ ] `/api/public/properties` returns property data
- [ ] `/api/public/faqs` returns FAQ data
- [ ] `/api/public/pricing` returns fee information

### 10.2 Authentication checks
- [ ] `/register` page loads with role selection
- [ ] Can register a new student account
- [ ] Receive verification email (check spam if not received)
- [ ] Click verification link → redirected to app
- [ ] `/login` page loads
- [ ] Can login with registered credentials
- [ ] Redirected to `/student` dashboard after login
- [ ] `/forgot-password` sends reset email
- [ ] Reset link works → password updated
- [ ] Can login with new password
- [ ] Logout works (via header menu)
- [ ] Protected pages redirect to `/login` when not authenticated

### 10.3 Role dashboards
- [ ] Student dashboard shows real data (bookings, favourites, etc.)
- [ ] Landlord dashboard shows real data (properties, units, etc.)
- [ ] Agent dashboard shows real data (assignments, etc.)
- [ ] Admin dashboards require correct permissions

### 10.4 Cron jobs
- [ ] GitHub Actions workflows appear in Actions tab
- [ ] Manual workflow trigger returns HTTP 200
- [ ] Notification worker delivers in-app notifications

### 10.5 Security checks
- [ ] `PAYOUTS_ENABLED=false` in Vercel env
- [ ] Service role key not visible in browser source
- [ ] Anon users cannot access `/api/v1/student/bookings`
- [ ] Students cannot access `/api/v1/admin/*` endpoints

---

## 11. TROUBLESHOOTING

### Auth redirects not working
- Check Supabase Dashboard → Authentication → URL Configuration
- Ensure Site URL matches your Vercel URL exactly
- Ensure Redirect URLs include `https://your-project.vercel.app/**`

### Cron jobs failing
- Check GitHub repo → Settings → Secrets → `CRON_SECRET` exists
- Check GitHub repo → Settings → Variables → `VERCEL_PREVIEW_URL` exists
- Ensure `VERCEL_PREVIEW_URL` has no trailing slash
- Ensure `CRON_SECRET` in GitHub matches Vercel env var

### Email not sending
- Check `RESEND_API_KEY` is set in Vercel env
- Check the key starts with `re_`
- Check Resend dashboard for delivery logs
- In-app notifications still work without email

### Rate limiting not working
- Check `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set
- Check Upstash console for connection logs
- Without Redis, mutations are fail-closed (503) and reads are fail-open

### Images not uploading
- Check Cloudinary credentials are set
- Check upload preset `netlodge_unsigned` exists
- Check Cloudinary dashboard for upload logs

### Paystack webhook not receiving
- Check webhook URL in Paystack dashboard matches your Vercel URL
- Ensure the path is exactly `/api/webhooks/paystack`
- Check Vercel function logs for webhook hits
- The webhook returns 200 for all valid requests (even ignored ones)
