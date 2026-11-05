# NetLodge — API Documentation

**Base URL:** `https://netlodge.vercel.app` (production) or `http://localhost:3000` (dev)
**Total routes:** 122 Next.js Route Handlers in `src/app/api/`
**Auth pattern:** Supabase cookie session + optional Bearer token for cron/webhooks

---

## 1. Overview

Every API route is a Next.js Route Handler (`route.ts`) under `src/app/api/`. Routes are organised by domain — `auth`, `payments`, `paystack`, `bookings`, `student`, `landlord`, `agent`, `admin`, `cron`, `uploads`, `account`, `notifications`, `reviews`, `referrals`, `saved-searches`, `analytics`, `health`, `chat`.

All routes return JSON. Errors use a consistent shape:

```json
{ "error": "Human-readable message", "retryAfter": 60 }
```

Error messages are sanitised via `src/lib/utils/error-sanitize.ts` to avoid leaking internal details (stack traces, SQL fragments, file paths).

## 2. Authentication Pattern

### Cookie-based session (default)

Most routes authenticate via the Supabase SSR cookie session:

```ts
import { createClient } from "@/lib/supabase/server";
const supabase = createClient();
const { data: { user } } = await supabase.auth.getUser();
if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
```

The session is refreshed on every request by `src/proxy.ts` middleware.

### Bearer token (cron + webhooks)

Cron endpoints accept a Bearer token compared against `CRON_SECRET`:

```ts
import { timingSafeEqual } from "@/lib/security/timing-safe";
const auth = request.headers.get("authorization");
if (!auth || !timingSafeEqual(auth.replace("Bearer ", ""), process.env.CRON_SECRET!)) {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
```

Webhooks verify HMAC-SHA512 signatures using the provider secret (Paystack).

### Role checks

Admin routes use `requireRole(["super_admin", ...])` from the service layer (e.g., `src/lib/supabase/admin-service.ts`). The role check is enforced at the database level via SECURITY DEFINER RPCs — the API layer never grants privileges.

## 3. Rate Limiting

`securityCheck` from `src/lib/security/api-security.ts` is applied to **all 122 API routes** that accept mutations. It combines:

1. **Rate limiting** — token bucket per IP + scope
2. **CSRF origin validation** — `validateOrigin(request)` checks the `Origin` header against `NEXT_PUBLIC_SITE_URL`

### Token bucket

- **Algorithm:** Token bucket per IP + endpoint scope
- **Distributed:** Upstash Redis when `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set
- **In-memory fallback:** Per-instance Map when Redis is not configured
- **Fail policy:** Sensitive endpoints (payment init, refunds, payouts, reconciliation) **fail closed** (429) if Redis is configured but unreachable; non-sensitive endpoints **fail open** (fall back to in-memory)

### Rate limits by endpoint type

| Endpoint type | Burst | Sustained | Fail policy |
|---|---|---|---|
| Payment initialization | 5 | 0.2/s | Fail closed |
| Refund create/review | 5 | 0.2/s | Fail closed |
| Payout approve/reject | 5 | 0.2/s | Fail closed |
| Reconciliation run | 2 | 0.1/s | Fail closed |
| Student ticket create | 3 | 0.1/s | Fail open |
| Student ticket reply | 5 | 0.2/s | Fail open |
| Uploads | 10 | 0.5/s | Fail open |
| Admin reads | 30 | 2/s | Fail open |
| Student reads | 30 | 2/s | Fail open |
| Auth pages (client-side) | 5/min | — | 5-min lockout |

### Exempt routes

- `/api/health` — public liveness probe
- `/api/paystack/webhook` — verified by HMAC-SHA512 signature
- `/api/paystack/chargeback-webhook` — verified by HMAC-SHA512 signature
- `/api/referral/click` — anonymous public endpoint

## 4. Key Endpoints by Function

### 4.1 Auth

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/auth/check-lockout` | Check if account is locked (R1 brute force) |
| `POST` | `/api/auth/record-login` | Record login event for rule evaluation |

### 4.2 Payments

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/payments/initiate` | Initialize Paystack transaction (amount from `booking.outstanding_kobo`) |
| `GET` | `/api/payments/verify?reference=...` | Verify Paystack transaction server-side |
| `POST` | `/api/paystack/webhook` | Paystack webhook (charge.success, charge.failed) |
| `POST` | `/api/paystack/chargeback-webhook` | Paystack chargeback webhook |

### 4.3 Bookings

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/bookings/[bookingId]/move-in-out` | Upload move-in/move-out evidence |
| `POST` | `/api/booking-modifications` | Request booking modification |
| `POST` | `/api/booking-modifications/[modificationId]/approve` | Approve modification |
| `POST` | `/api/booking-modifications/[modificationId]/reject` | Reject modification |

### 4.4 Student

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/student/notifications` | List notifications |
| `POST` | `/api/student/notifications/[notificationId]/read` | Mark notification read |
| `GET` | `/api/student/support/tickets` | List own tickets |
| `POST` | `/api/student/support/tickets` | Create ticket |
| `GET` | `/api/student/support/tickets/[ticketId]` | Ticket detail |
| `POST` | `/api/student/support/tickets/[ticketId]/reply` | Reply to ticket |
| `POST` | `/api/student/support/tickets/[ticketId]/close` | Close ticket |

### 4.5 Landlord

| Method | Path | Purpose |
|---|---|---|
| `GET` / `POST` | `/api/landlord/bank-details` | Get/save landlord bank details |
| `POST` | `/api/landlord/bank-details/verify` | Verify bank account via Paystack resolve |
| `POST` | `/api/landlord/staff/assign` | Assign staff to property |
| `POST` | `/api/landlord/properties/[id]/bulk-pricing` | Bulk price update |

### 4.6 Agent

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/agent/referrals` | Agent referral metrics |
| `GET` | `/api/agent/commissions` | Agent commission list |
| `GET` / `POST` | `/api/agent/bank-details` | Agent bank details |
| `POST` | `/api/agent/bank-details/verify` | Verify bank account |

### 4.7 Admin — Verification

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/verification/queue` | Officer review queue |
| `GET` | `/api/admin/verification/[caseId]` | Case detail |
| `POST` | `/api/admin/verification/[caseId]/review` | Approve/reject/request-info/escalate |
| `POST` | `/api/admin/verification/[caseId]/notes` | Add internal note |
| `POST` | `/api/admin/verification/lock-property` | Lock property structure |

### 4.8 Admin — Support

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/support/tickets` | Admin ticket queue |
| `GET` | `/api/admin/support/tickets/[ticketId]` | Ticket detail |
| `PATCH` | `/api/admin/support/tickets/[ticketId]/update` | Update ticket (assign, escalate, status) |
| `GET` | `/api/admin/support/tickets/[ticketId]/messages` | Ticket messages |
| `GET` / `POST` | `/api/admin/knowledge-base` | KB articles |
| `GET` | `/api/admin/knowledge-base/[slug]` | Single article |

### 4.9 Admin — Finance

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/finance/metrics` | Dashboard metrics |
| `GET` | `/api/admin/finance/payments` | Payments list |
| `GET` | `/api/admin/finance/payments/[paymentId]` | Payment detail |
| `POST` | `/api/admin/finance/payments/[paymentId]/requery` | Requery Paystack |
| `GET` | `/api/admin/finance/refunds` | Refund list |
| `POST` | `/api/admin/finance/refunds/[refundId]/review` | Approve/reject refund |
| `GET` | `/api/admin/finance/payouts` | Payout list |
| `GET` | `/api/admin/finance/payouts/[payoutId]` | Payout detail |
| `POST` | `/api/admin/finance/payouts/[payoutId]/approve` | Approve payout |
| `POST` | `/api/admin/finance/payouts/[payoutId]/reject` | Reject payout |
| `GET` | `/api/admin/finance/commissions` | Commission list |
| `GET` | `/api/admin/finance/disputes` | Dispute list |
| `POST` | `/api/admin/finance/disputes/create` | Create dispute |
| `PATCH` | `/api/admin/finance/disputes/[disputeId]` | Update dispute |
| `POST` | `/api/admin/finance/disputes/[disputeId]/transition` | Dispute state transition |
| `GET` | `/api/admin/finance/reconciliation` | Reconciliation records |
| `POST` | `/api/admin/finance/reconciliation/run` | Trigger reconciliation |
| `POST` | `/api/admin/finance/reconciliation/[recordId]/resolve` | Resolve discrepancy |
| `GET` / `POST` | `/api/admin/finance/settings` | Fee settings (read-only currently) |
| `GET` | `/api/admin/finance/payments` | Finance payments list |

### 4.10 Admin — Users & System

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/users` | User list |
| `GET` | `/api/admin/users/[userId]` | User detail |
| `POST` | `/api/admin/users/[userId]/role` | Change user role |
| `POST` | `/api/admin/users/[userId]/status` | Suspend/reactivate user |
| `GET` | `/api/admin/audit-logs` | Audit log list (immutable) |
| `GET` | `/api/admin/metrics` | Platform metrics |
| `GET` | `/api/admin/analytics/funnel` | Booking funnel |
| `GET` | `/api/admin/analytics/landlord-performance` | Landlord leaderboard |
| `GET` | `/api/admin/announcements` | Announcements list |
| `POST` | `/api/admin/announcements` | Create announcement |
| `PATCH` | `/api/admin/announcements/[id]` | Update announcement |
| `GET` | `/api/admin/integrations` | Integration health |
| `GET` | `/api/admin/login-events` | Login events |
| `GET` | `/api/admin/login-alerts` | Login alerts |
| `POST` | `/api/admin/login-alerts/[id]/resolve` | Resolve alert |
| `GET` | `/api/admin/testimonials` | Testimonial list |
| `POST` | `/api/admin/testimonials/[testimonialId]/review` | Approve/reject testimonial |
| `GET` | `/api/admin/cache-invalidate` | Cache invalidation tool |

### 4.11 Admin — DSAR

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/dsar` | DSAR list |
| `GET` | `/api/admin/dsar/[id]` | DSAR detail |
| `POST` | `/api/admin/dsar/[id]/start` | Start processing |
| `POST` | `/api/admin/dsar/[id]/fulfill` | Fulfill DSAR |
| `POST` | `/api/admin/dsar/[id]/reject` | Reject DSAR |

### 4.12 Admin — Settings Changes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/settings` | Platform settings |
| `POST` | `/api/admin/settings/submit` | Submit settings change |
| `GET` | `/api/admin/settings/changes` | Pending changes |
| `POST` | `/api/admin/settings/changes/[changeId]/approve` | Approve change |
| `POST` | `/api/admin/settings/changes/[changeId]/reject` | Reject change |

### 4.13 Account & NDPA

| Method | Path | Purpose |
|---|---|---|
| `GET` / `POST` | `/api/account/consent` | Get/grant/withdraw consent |
| `POST` | `/api/account/dsar` | Submit DSAR |
| `POST` | `/api/account/delete-request` | Request account deletion |
| `POST` | `/api/account/delete-cancel` | Cancel deletion request |

### 4.14 Uploads

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/uploads/property-image` | Upload property image |
| `POST` | `/api/uploads/room-photo` | Upload room photo |
| `POST` | `/api/uploads/room-media` | Upload room video/panorama |
| `POST` | `/api/uploads/verification-evidence` | Upload verification evidence |
| `POST` | `/api/uploads/ticket-attachment` | Upload ticket attachment |
| `POST` | `/api/uploads/signed-url` | Get Cloudinary signed URL (1h expiry) |

### 4.15 Notifications

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/notifications/push/subscribe` | Subscribe to web push |
| `POST` | `/api/notifications/send-email` | Send email (admin) |
| `POST` | `/api/notifications/sms/send` | Send SMS (admin) |

### 4.16 Reviews

| Method | Path | Purpose |
|---|---|---|
| `GET` / `POST` | `/api/reviews` | List/create review |
| `POST` | `/api/reviews/[reviewId]/respond` | Landlord response |

### 4.17 Referrals & Saved Searches

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/referrals` | List own referrals |
| `POST` | `/api/referral/click` | Anonymous click tracking |
| `GET` / `POST` | `/api/saved-searches` | List/create saved searches |
| `DELETE` | `/api/saved-searches/[searchId]` | Delete saved search |

### 4.18 Cron

| Method | Path | Schedule | Purpose |
|---|---|---|---|
| `GET` | `/api/cron/reconciliation` | `0 2 * * *` | Daily reconciliation |
| `GET` | `/api/cron/retention` | `0 5 * * *` | File retention |
| `GET` | `/api/cron/process-deletions` | `30 5 * * *` | Account deletion processing |
| `GET` | `/api/cron/saved-searches` | `0 6 * * *` | Saved search digests |
| `GET` | `/api/cron/process-agent-commissions` | `0 7 * * *` | Agent commission processing |

### 4.19 Other

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Liveness + readiness (200 ok / 503 error) |
| `POST` | `/api/analytics/track` | GA4 event forwarding |
| `POST` | `/api/chat` | Z.ai chat widget proxy |
| `POST` | `/api/maintenance` | Maintenance request |
| `GET` / `POST` | `/api/bank-details` | Universal bank details (all roles) |
| `POST` | `/api/bank-details/verify` | Verify bank account |
| `GET` | `/api/support/ticket-attachment` | Get signed URL for ticket attachment |
| `GET` | `/api/manager/permissions` | Manager permissions |
| `GET` | `/api/manager/profile` | Manager profile |
| `GET` | `/api/admin/sms-log` | SMS log viewer |

## 5. Response Codes

| Code | Meaning |
|---|---|
| `200` | Success |
| `201` | Created |
| `400` | Bad request (validation error) |
| `401` | Unauthorized (no session) |
| `403` | Forbidden (wrong role) |
| `404` | Not found |
| `409` | Conflict (e.g., already confirmed) |
| `422` | Unprocessable entity (business rule violation) |
| `429` | Rate limited |
| `500` | Internal server error (sanitised message) |
| `503` | Service unavailable (Supabase unreachable, returned by `/api/health`) |

## 6. Idempotency

| Surface | Mechanism |
|---|---|
| Payment confirmation | `confirm_payment` RPC checks `payment.status === 'successful' && payment.confirmed_by_backend` at start; returns `already_confirmed` |
| Webhook processing | Payment reference is unique; same Paystack transaction can't create two payment rows |
| Booking creation | `FOR UPDATE` on room row + partial unique index `uq_bookings_one_active_per_unit` |
| Refund creation | `FOR UPDATE` on payment row; terminal status guard |
| Notification creation | `create_notification` RPC deduplicates on `(user_id, type, title, href)` within 24h |
| Ledger entries | Unique constraint on `(entry_type, reference)` — duplicate insert is a no-op |
