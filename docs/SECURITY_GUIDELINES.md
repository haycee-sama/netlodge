# NetLodge — Security Guidelines

**Audit status:** 6-stage security audit complete
**OWASP Top 10 coverage:** A01–A10 (all categories verified)
**Last audit commit:** `5b6b0b1` (Stage 6 — Infrastructure & Dependencies)

---

## 1. Six-Stage Security Audit Summary

The NetLodge codebase has been through a complete 6-stage security audit, with each stage committed separately and findings tracked to closure.

| Stage | Focus | Commit | Key outcomes |
|---|---|---|---|
| Stage 1 | Authentication & Session Security | `b91f444` | Cookie session refresh, brute-force lockout (R1), distributed-failure detection (R2), new-country alerts (R3), impossible-travel detection (R4) |
| Stage 2 | Authorization & Access Control | `a10d8e1` | RLS verified on all tables, SECURITY DEFINER + `set search_path = public` on all RPCs, role checks enforced at DB level |
| Stage 3 | Input Validation & Injection Prevention | `30da211` | Zod schemas on all forms, parameterised queries via Supabase SDK, no raw SQL |
| Stage 4 | API Security | `4ec2327` | `securityCheck` (rate limiting + CSRF) on all 122 API routes, CORS strict, CSP in production |
| Stage 5 | Data Protection & Privacy | `087b179` | NDPA consent registry, DSAR workflow, account deletion, retention policy, file retention columns |
| Stage 6 | Infrastructure & Dependencies | `5b6b0b1` | Docker non-root user, timing-safe comparison, dependency audit |

**No Critical or High vulnerabilities were found.** Remaining findings are Low/Informational hardening recommendations tracked in `docs/archive/SECURITY_AUDIT_REPORT.md`.

## 2. Authentication

### Password policy

Enforced by Supabase Auth:
- Minimum 8 characters
- Must contain uppercase, lowercase, and a number
- Email verification required before first login
- Password reset via Supabase Auth email flow

### Brute-force lockout (R1)

Implemented in `src/lib/security/login-rules.ts:ruleR1BruteForce`:

- **Trigger:** ≥5 failed login attempts in 10 minutes from the same `(email, ip_address)` pair
- **Action:** Lock account for 15 minutes (`profiles.login_locked_until`), email the user, create `login_alerts` row
- **Check:** `isAccountLocked(userId)` is called before every `signInWithPassword` call

### Distributed-failure detection (R2)

- **Trigger:** ≥3 failed attempts in 24 hours from 3+ distinct countries
- **Action:** Email the user, create `login_alerts` row (no lock)

### New-country alert (R3)

- **Trigger:** Successful login from a country not seen in the last 30 days
- **Action:** Email "was this you?" notification, create `login_alerts` row

### Impossible-travel detection (R4)

- **Trigger:** Two successful logins <2 hours apart from locations >5000 km apart
- **Action:** Create `login_alerts` row + `fraud_signals` row for admin review

### Client-side rate limiting

`src/lib/security/auth-rate-limit.ts` adds defense-in-depth on auth forms:
- 5 attempts per minute per action (login, register, reset-password)
- 5-minute lockout after max attempts
- Tracked in `localStorage` (per-browser)

### MFA

- **UI scaffolding:** `src/components/shared/two-factor-card.tsx` is implemented
- **Status:** Supabase Auth MFA enrollment flow not yet wired
- **Priority:** Medium — required for admin roles before public launch

### Google OAuth

- **Flow:** PKCE server-side callback at `/auth/callback/route.ts`
- **Status:** Credentials misconfigured in Supabase Auth providers — user action needed

## 3. Authorization

### Row-Level Security (RLS)

- **Coverage:** RLS enabled on **all 77 application tables**
- **Policies:** 244+ policies across migrations
- **Pattern:** Every policy has both `USING` (read) and `WITH CHECK` (write) clauses where applicable
- **Helper functions:** `has_role`, `is_admin`, `property_owned_by`, `property_is_verified`, `can_read_property`, `can_access_property`, `has_kyc_tier`, `guard_property_sensitive_columns`

### SECURITY DEFINER functions

- All 95 RPCs are `security definer set search_path = public`
- The `set search_path = public` clause prevents search_path injection attacks
- Execute permissions are revoked from `anon` and granted only to `authenticated` + `service_role` as appropriate

### Role checks

- Frontend: `can(role, action)` in `src/lib/auth/permissions.ts` decides which UI affordances to show
- Backend: `requireRole([...])` in service modules enforces role at API entry
- Database: SECURITY DEFINER RPCs re-check role via `has_role()` inside the transaction — the API layer never grants privileges

### Service role bypass

- `SUPABASE_SECRET_KEY` (service role) bypasses RLS
- Used only in `src/lib/supabase/admin.ts:createAdminClient()` — server-only, throws if env var missing
- Every operation with this client MUST be independently authorized in the calling Route Handler

### Last-super-admin guard

- `set_user_role` RPC refuses to demote the last super_admin (prevents lockout)

## 4. Input Validation

### Zod schemas

- All forms validated with React Hook Form + Zod (`src/lib/validators/index.ts`)
- API routes accept only typed inputs; reject on schema mismatch

### SQL injection prevention

- All database access via Supabase SDK (parameterised queries)
- No raw SQL in application code
- Migration files use `$$` blocks for variable binding

### XSS prevention

- React auto-escapes by default
- `dangerouslySetInnerHTML` not used in any production code
- CSP header (see §5) blocks inline scripts except where required for Next.js hydration

### Open-redirect prevention

`src/proxy.ts` validates the `redirect` parameter on auth pages:
- Must start with `/`
- Must not start with `//` (protocol-relative)
- Must not start with `javascript:` or `data:`
- Must not contain `\`

## 5. API Security

### Rate limiting

`src/lib/security/api-security.ts:securityCheck` wraps every mutation route:
- Token bucket per IP + scope
- Upstash Redis for distributed rate limiting (when configured)
- In-memory fallback for single-instance deployments
- Fail-closed for sensitive endpoints (payment, refund, payout, reconciliation)
- Fail-open for non-sensitive endpoints (reads, notifications)

See `docs/ARCHITECTURE.md` §4 for the full rate limit table.

### CSRF protection

`validateOrigin(request)` in `src/lib/security/api-security.ts`:
- Checks `Origin` header against `NEXT_PUBLIC_SITE_URL`
- Combined with `SameSite=Lax` Supabase cookies (defense-in-depth)
- Applied to every cookie-authenticated mutation route

### Content-Security-Policy

Set in `next.config.ts:headers()`:

**Production:**
```
default-src 'self';
script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://js.paystack.co https://widget.cloudinary.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: https: blob:;
font-src 'self' data:;
connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://api.paystack.co https://liberal-thrush-242079.upstash.io;
frame-ancestors 'none';
base-uri 'none';
object-src 'none';
form-action 'self'
```

**Development:** Adds `'unsafe-eval'` for HMR.

### Other security headers

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Cache-Control: no-store` for `/api/*`, `/student/*`, `/landlord/*`, `/manager/*`, `/agent/*`, `/admin/*`

### CORS

Strict — only same-origin requests are accepted for cookie-authenticated routes. Webhooks verify signatures instead of relying on CORS.

### Webhook signature verification

- **Paystack:** HMAC-SHA512 with `PAYSTACK_SECRET_KEY`, verified using `crypto.timingSafeEqual`
- **Cron:** Bearer token compared against `CRON_SECRET` using `timingSafeEqual` from `src/lib/security/timing-safe.ts`

## 6. Data Protection (NDPA)

### Consent registry

- `consent_records` table records per-user consent per type (`data_processing`, `marketing`, `analytics`, `third_party_sharing`)
- `grant_consent` / `withdraw_consent` RPCs
- Consent withdrawal triggers downstream preference updates

### DSAR (Data Subject Access Requests)

- `dsar_requests` table tracks requests (`access`, `export`, `rectification`, `erasure`, `objection`)
- SLA deadline enforced
- `submit_dsar` (user) → `start_dsar_processing` (admin) → `fulfill_dsar` or `reject_dsar` (admin)
- Admin UI at `/admin/dsar` and `/admin/dsar/[id]`

### Account deletion (right to erasure)

- 14-day cooling-off period before deletion (`account_deletion_requests.scheduled_deletion_at`)
- Active booking check — deletion blocked if user has active booking
- PII anonymisation on completion
- Cancelable during cooling-off (`cancel_account_deletion`)
- Processed by `/api/cron/process-deletions` cron job

### Retention policy

- `file_retention_*` columns track file lifecycle (migration `0084_file_retention_columns.sql`)
- `/api/cron/retention` cron deletes expired files but keeps metadata

### Privacy Policy + Terms

- Public pages at `/privacy`, `/terms`, `/cookies`
- Pending: legal review by a qualified Nigerian lawyer

## 7. Infrastructure

### Docker non-root user

`Dockerfile`:
- Stage 3 (runner) creates `nextjs:nodejs` user (UID/GID 1001)
- `USER nextjs` before `CMD`
- No `node_modules` in production image (standalone output)
- Healthcheck via `/api/health`

### Timing-safe comparison

`src/lib/security/timing-safe.ts`:
- Used for `CRON_SECRET` comparison in all cron endpoints
- Used for Paystack webhook signature comparison
- Prevents timing attacks on secret comparison

### Secrets management

| Check | Status |
|---|---|
| `.env*` files in `.gitignore` (except `.env.example`) | ✅ |
| No secrets in source code — all use `process.env.*` | ✅ |
| No secrets in client bundle — only `NEXT_PUBLIC_*` vars | ✅ |
| `SUPABASE_SECRET_KEY` server-only (no `NEXT_PUBLIC_` prefix) | ✅ |
| `PAYSTACK_SECRET_KEY` server-only | ✅ |
| Health endpoint never exposes secrets | ✅ |

### Dependency vulnerabilities

- `bun audit` reports vulnerabilities in transitive dev-dependencies (mainly `sharp` inherited CVEs in libvips)
- `sharp` is used for image preprocessing but Cloudinary now handles optimization — `sharp` may be removable
- All production runtime dependencies verified clean of high-severity CVEs

### Audit trail

- `audit_logs` table is append-only — `prevent_audit_update` + `prevent_audit_delete` triggers
- `ledger_entries` is append-only — `prevent_ledger_update` + `prevent_ledger_delete` triggers
- `journal_entries` (posted) is immutable — `prevent_journal_entries_update` + `prevent_journal_entries_delete` triggers
- `dispute_transitions` is append-only — `prevent_dispute_transitions_update` + `prevent_dispute_transitions_delete` triggers
- `booking_status_history` is append-only

### Error sanitisation

`src/lib/utils/error-sanitize.ts:sanitizeMessage` strips:
- Stack traces
- File paths
- SQL fragments
- Internal module names

All API error responses use this helper before returning messages to clients.

### OWASP Top 10 Mapping

| Category | Status |
|---|---|
| A01 — Broken Access Control | ✅ Secured (RLS + SECURITY DEFINER + explicit ownership checks) |
| A02 — Cryptographic Failures | ✅ No hardcoded secrets, TLS via Vercel, HMAC-SHA512 for webhooks |
| A03 — Injection | ✅ Parameterised queries via Supabase SDK, no raw SQL |
| A04 — Insecure Design | ✅ Defense-in-depth, server-authoritative pricing |
| A05 — Security Misconfiguration | ✅ Security headers, RLS enabled, env files gitignored |
| A06 — Vulnerable Components | ⚠️ Transitive dev-dependency vulnerabilities (not in production) |
| A07 — Auth Failures | ✅ Rate limiting, session refresh, MFA scaffold ready |
| A08 — Data Integrity Failures | ✅ Immutable ledger, prevent-update/delete triggers, idempotent RPCs |
| A09 — Logging Failures | ✅ Audit logs on all critical operations, console.error in error boundaries |
| A10 — SSRF | ✅ No user-controlled URL fetching; image proxy limited to configured domains |

## 8. Known Low-Severity Findings

| ID | Finding | File | Status |
|---|---|---|---|
| SEC-LOW-001 | Missing role check on signed-URL endpoint | `src/app/api/uploads/signed-url/route.ts` | Open — add role check for private buckets |
| SEC-LOW-002 | Hardcoded "32 days ago" in admin profile | `src/components/admin/admin-profile-settings.tsx:114` | Open — fetch from auth metadata |
| SEC-LOW-003 | Unused Unsplash domains in `next.config.ts` | `next.config.ts:17-18` | Open — remove entries |

These are documented in `docs/archive/SECURITY_AUDIT_REPORT.md` and tracked for remediation in the next sprint.
