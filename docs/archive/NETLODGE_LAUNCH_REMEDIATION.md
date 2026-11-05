# NetLodge — Launch Remediation Checklist

**Date:** 2026-11-03
**Audit report:** `docs/NETLODGE_PRE_LAUNCH_AUDIT.md`
**Current verdict:** CONDITIONAL GO

---

## Revalidation Summary

| Finding | Audit claim | Revalidation | Status |
|---|---|---|---|
| TypeScript | 0 errors | ✅ Confirmed (0 errors) | RESOLVED |
| Unit tests | 79 pass / 1 skip | ✅ Confirmed (79 pass / 1 skip) | RESOLVED |
| Paystack webhook | HMAC-SHA512 + idempotency | ✅ Code verified: `timingSafeEqual`, `createHmac`, `confirm_payment` RPC, amount+currency validation, duplicate handling | CODE CORRECT — needs E2E test |
| Email (Resend) | Not verified | ✅ Code exists: `sendEmailNotification()` calls `/api/notifications/send-email`, 10 templates. Silently skips if `RESEND_API_KEY` not set | CODE CORRECT — needs domain config |
| Monitoring | Not configured | ✅ Confirmed: 0 references to Sentry/monitoring in codebase | NOT IMPLEMENTED |
| Playwright | 3 specs, not run | ✅ Confirmed: homepage, auth, discovery specs exist. Authenticated journeys not covered | NOT EXECUTED |
| Chat widget | Z.ai balance error | ✅ Confirmed: error 1113 "Insufficient balance". Code correct, endpoint correct, model `glm-4-plus` correct | USER ACTION NEEDED |
| IDOR on signed URLs | P1 vulnerability | ✅ FIXED (commit `51066ee`): role check added for private buckets | RESOLVED |

---

## Outstanding Issues

### P0 — Launch blockers

| ID | Issue | Severity | Dependencies | Acceptance criteria | Verification method |
|---|---|---|---|---|---|
| LB-01 | Paystack webhook not tested E2E | P0 | Paystack dashboard access | Webhook receives `charge.success`, verifies signature, calls `confirm_payment`, booking transitions to `confirmed` | Trigger test payment via Paystack test card, verify webhook fires, check booking status in DB |
| LB-02 | Email delivery not verified | P0 | Resend account + verified domain | Booking confirmation, receipt, password reset emails arrive in inbox | Send test email via `/api/notifications/send-email`, verify receipt |
| LB-03 | No monitoring configured | P0 | Sentry/UptimeRobot account | Error tracking + uptime monitoring active | Configure Sentry DSN, verify test error captured |

### P1 — High priority

| ID | Issue | Severity | Dependencies | Acceptance criteria | Verification method |
|---|---|---|---|---|---|
| LB-04 | Playwright E2e tests not run | P1 | Browser + test data | All 3 spec files pass | `npx playwright test` |
| LB-05 | Chat widget — Z.ai balance | P1 | User recharges Z.ai account | `/api/chat/test` returns `configured: true` with real AI response | Visit `/api/chat/test` |
| LB-06 | Manager full journey not walked | P1 | Manager account (created) | 8-step journey completes | Browser walk-through |
| LB-07 | Agent full journey not walked | P1 | Agent account (created) | 8-step journey completes | Browser walk-through |

### P2 — Medium priority

| ID | Issue | Severity | Dependencies | Acceptance criteria | Verification method |
|---|---|---|---|---|---|
| LB-08 | Auth callback route/page conflict | P2 | None | Local build passes | `npx next build` succeeds |
| LB-09 | web-push module not installed | P2 | None | Push notifications work OR feature removed | Install `web-push` OR remove import |
| LB-10 | 11 ESLint errors | P2 | None | 0 errors | `npx eslint src/` |
| LB-11 | 55 dependency vulnerabilities | P2 | None | Vulnerabilities patched | `bun update` |
| LB-12 | No JSON-LD structured data | P2 | None | Organization schema present | Check page source |

### P3 — Low priority

| ID | Issue | Severity | Dependencies | Acceptance criteria | Verification method |
|---|---|---|---|---|---|
| LB-13 | Facility chip aria-labels | P3 | None | All chips have accessible text | Screen reader test |
| LB-14 | Transactions CSV export | P3 | None | Export button works | Click export, verify CSV |
| LB-15 | Saved searches page naming | P3 | None | Page matches API | Navigate to /student/saved |

---

## Phase A — Payment Verification

### What can be verified (code inspection)
- ✅ HMAC-SHA512 signature verification using `createHmac` + `timingSafeEqual`
- ✅ Idempotency: checks `payment.status === "successful" && confirmed_by_backend` before processing
- ✅ Defense in depth: re-verifies transaction via `verifyTransaction()` Paystack API
- ✅ Amount validation: compares `verified.amount` with `payment.amount_kobo`
- ✅ Currency validation
- ✅ Atomic confirmation via `confirm_payment()` SECURITY DEFINER RPC
- ✅ Notifications on success (in-app + email + landlord)
- ✅ Charge failed handling
- ✅ Unhandled events → 200 (prevent Paystack retries)

### What cannot be verified (requires Paystack dashboard)
- ❌ Webhook URL not registered in Paystack dashboard
- ❌ No test transaction triggered
- ❌ Real HMAC signature not tested against actual Paystack payload

### Resolution
**User action required:**
1. Go to Paystack Dashboard → Settings → API Keys & Webhooks
2. Add webhook URL: `https://netlodge.vercel.app/api/paystack/webhook`
3. Trigger a test payment using test card `4084 0840 8408 4081`
4. Verify the webhook fires and the booking transitions to `confirmed`

**Code is correct.** The implementation handles all edge cases (duplicate webhooks, amount mismatch, currency mismatch, already-confirmed payments, failed charges). The only gap is E2E testing which requires Paystack dashboard access.

---

## Phase B — Email Delivery

### What can be verified (code inspection)
- ✅ `sendEmailNotification()` calls `/api/notifications/send-email` API route
- ✅ 10 email template functions exist in `email-templates.ts`
- ✅ Silently skips if `RESEND_API_KEY` not set (graceful degradation)
- ✅ Email triggered on: payment confirmation, booking confirmation, landlord notification

### What cannot be verified
- ❌ `RESEND_API_KEY` not confirmed as set on Vercel
- ❌ `RESEND_FROM_EMAIL` not confirmed as set
- ❌ No verified sending domain
- ❌ No inbox to verify delivery

### Resolution
**User action required:**
1. Create Resend account at resend.com
2. Add + verify a sending domain (e.g., `mail.netlodge.com.ng`)
3. Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` in Vercel env vars
4. Test by triggering a booking confirmation and checking the inbox

---

## Phase C — Automated E2E Testing

### Status
- 3 Playwright spec files exist: `homepage.spec.ts`, `auth.spec.ts`, `discovery.spec.ts`
- Not yet executed in this session
- Authenticated journeys (booking, payment, admin) NOT covered

### Plan
1. Run `npx playwright test` to execute existing specs
2. Fix any failures
3. Document results

---

## Phase D — Role and Permission Verification

### Status
- All 8 roles created and verified for sign-in
- Role normalization fixed (`property_manager` → `manager`)
- Manager + agent sign-in verified on production
- Full 8-step journeys not walked

### Plan
1. Walk student journey (search → book → pay → receipt)
2. Walk landlord journey (create property → rooms → verification)
3. Walk VO journey (queue → approve → reject → view evidence)
4. Walk admin journey (users → settings → audit)
5. Walk manager journey (dashboard → assigned properties)
6. Walk agent journey (dashboard → referrals)

---

## Phase E — Monitoring and Reliability

### Status
- No monitoring configured (0 references in codebase)
- No error tracking (Sentry)
- No uptime monitoring

### Resolution
**User action required:**
1. Create Sentry account → add DSN to Vercel env vars
2. Create UptimeRobot monitor for `https://netlodge.vercel.app`
3. Configure Vercel Analytics (built-in)

---

## Phase F — Chat Widget

### Status
- Code is correct: tries `glm-4-plus` model at `https://api.z.ai/api/paas/v4`
- API key is valid (authenticates successfully)
- Error 1113: "Insufficient balance or no resource package. Please recharge."

### Resolution
**User action required:** Recharge Z.ai account at https://z.ai
- The `glm-4-plus` model is recognized but requires balance
- Once recharged, the chat widget will work automatically — no code changes needed
- The fallback (canned help links) works in the meantime

---

## Resolved Issues

| ID | Issue | Resolution | Commit |
|---|---|---|---|
| SEC-IDOR | IDOR on signed URL endpoint | Added role check for private buckets | `51066ee` |
| SEC-VO | VO can't view evidence documents | Added ViewEvidenceButton with signed URL | `ce06057` |
| SEC-REJECT | VO can't reject verification cases | Migration 0054 + guard_property_sensitive_columns | `233a4aa` |
| SEC-AUDIT | Finance admin can't view audit trail | Added finance_admin to requireRole | `233a4aa` |
| SEC-REFUND | Refund modal UUID mismatch | API accepts reference, resolves to UUID | `233a4aa` |
| SEC-ESCALATE | Escalations list empty | Fixed filter (escalated_to IS NOT NULL) | `233a4aa` |
| DB-COUNTERS | Property counters stale | Migration 0055 triggers auto-refresh | `d10d51a` |
| DB-PRICE | Price display wrong | Migration 0056 + Price component range | `d10d51a` |
| UX-LANG | Language switcher on dashboards | Removed from role-shell, added to settings | `f036c9c` |
| UX-DROPDOWN | University dropdown overflow | short_name + truncated full_name | `5e877c1` |
| UX-KYCNAV | KYC missing from student nav | Added Verification + Messages to sidebar | `5e877c1` |
| UX-VERIFY | Verification submit modal | Dialog with document upload + duplicate prevention | `5e877c1` |
| UX-ROOMEDIT | Room edit kobo labels | Naira labels + kobo↔Naira conversion | `d9f109d` |
| AUTH-MGR | Manager role normalization | property_manager → manager in auth-service | `4764709` |
| AUTH-ONBOARD | Manager/agent onboarding redirect | Exempted from onboarding gate | `fb3f017` |
