# NetLodge — Notification System Audit

**Date:** 2026-11-03
**Auditor:** Principal Software Architect

---

## 1. Database Tables

| Table | Migration | Purpose | Status |
|---|---|---|---|
| `notifications` | 0001 | In-app notifications | ✅ EXISTS — `id, user_id, type, title, body, href, read, created_at` |
| `notification_preferences` | 0001 | User preferences | ✅ EXISTS — `user_id, email_enabled, sms_enabled, push_enabled, urgent_alerts, daily_digest, updated_at` |
| `sms_log` | 0044 | SMS delivery log | ✅ EXISTS |
| `push_subscriptions` | 0045 | Push subscription storage | ✅ EXISTS |
| `notification_type` enum | 0001 | Notification type enum | ✅ EXISTS — `booking_update, payment_update, verification_update, message, system, promotion` |

### Missing columns/tables
- ❌ No `category` field on notifications (Critical/Action/Informational/Engagement)
- ❌ No `actor_user_id` (who triggered the notification)
- ❌ No `entity_type` / `entity_id` (what resource the notification is about)
- ❌ No `metadata` JSONB (structured context)
- ❌ No `expires_at` (notification expiration)
- ❌ No `read_at` timestamp (only boolean `read`)
- ❌ No notification delivery records table (email/push/SMS delivery tracking)
- ❌ No notification outbox/event table (reliable delivery)
- ❌ `notification_type` enum missing: `payout_update, dispute_update, security_alert, maintenance_update, delegation_update` (used in code but not in enum)

### Production data
- `notification_preferences`: 16 rows (auto-created on signup)
- `notifications`: 3 rows (all `payment_update` type)
- No other notification types have been triggered on production

---

## 2. Notification Infrastructure

### RPC: `create_notification(p_user_id, p_type, p_title, p_body, p_href)`
- **Migration:** 0009
- **Security:** SECURITY DEFINER, granted to authenticated + service_role
- **Deduplication:** ✅ Checks for existing notification with same user_id + type + title + href in last 24 hours → returns existing ID instead of creating duplicate
- **Returns:** notification UUID

### Notification service (`src/lib/supabase/notification-service.ts`)
- `fetchNotifications(request)` — lists user's notifications with unread count
- `markAllNotificationsRead(request)` — marks all as read
- Uses Supabase client with user's JWT (RLS enforced)
- **Server-only** module

### Email service (`src/lib/notifications/email.ts`)
- `sendEmailNotification({userId, type, title, body, href})` — fire-and-forget
- Calls internal API `/api/notifications/send-email`
- Silently skips if `RESEND_API_KEY` not configured
- **Non-blocking** — never throws, never fails the parent operation

### Email templates (`src/lib/notifications/email-templates.ts`)
6 template functions exist:
1. `notificationEmail` — generic template (default)
2. `bookingConfirmationEmail` — booking confirmed
3. `paymentReceiptEmail` — payment receipt
4. `welcomeEmail` — registration welcome
5. `paymentFailedEmail` — payment failed
6. `verificationResultEmail` — verification result

### Landlord notifications (`src/lib/notifications/landlord-notifications.ts`)
4 functions:
1. `resolveLandlordForBooking(bookingId)` — resolves landlord from booking → property
2. `notifyLandlordOfBookingConfirmation(bookingId)` — in-app + email + SMS
3. `notifyLandlordOfBookingCancellation(bookingId, cancelledBy, reason)` — in-app + email
4. `notifyLandlordOfPayoutSettlement(landlordId, amount, last4, payoutId)` — in-app + email + SMS

### SMS service (`src/lib/notifications/sms.ts`)
- `sendSms(input)` — sends via Termii gateway (requires `TERMII_API_KEY`)
- `sendCriticalSmsToUser(userId, message, category, metadata)` — resolves user's phone, sends SMS, logs to `sms_log`
- SMS categories defined in `sms-categories.ts`: `booking_confirmation, payment_failure, booking_cancellation, verification_decision, payout_settlement, dispute_update, account_deletion_warning, critical_alert`

### Push notifications (`src/lib/notifications/push.ts`)
- `subscribeToPush(input)` — stores subscription in `push_subscriptions`
- `unsubscribeFromPush(endpoint)` — deactivates subscription
- `sendPushNotification(input)` — sends via web-push (requires `web-push` package — NOT installed)
- **Status:** Code exists but `web-push` package not in `package.json` — push is non-functional

---

## 3. API Routes

| Route | Method | Purpose | Status |
|---|---|---|---|
| `/api/student/notifications` | GET | List student notifications + unread count | ✅ WORKING |
| `/api/student/notifications/[id]/read` | POST | Mark single notification as read | ✅ WORKING |
| `/api/admin/notifications` | GET | List admin notifications | ✅ WORKING |
| `/api/admin/notifications/[id]/read` | POST | Mark admin notification as read | ✅ WORKING |
| `/api/notifications/send-email` | POST | Internal email send endpoint | ✅ EXISTS |
| `/api/notifications/push/subscribe` | POST/DELETE | Push subscription management | ✅ EXISTS (web-push not installed) |
| `/api/notifications/sms/send` | POST | Internal SMS send endpoint | ✅ EXISTS |
| `/api/cron/saved-searches` | POST | Cron: saved search digest emails | ✅ EXISTS |

---

## 4. Notification Bell Component
- **File:** `src/components/shared/notification-bell.tsx` (199 lines)
- **Polling:** Fetches unread count every 30 seconds (NOT realtime)
- **Features:** Unread badge, dropdown with recent notifications, mark as read, mark all as read, "View all" link
- **Missing:** No Supabase Realtime subscription (uses polling instead)

---

## 5. Notification Pages
- `/student/notifications` — list + mark read + empty state ✅
- `/landlord/notifications` — route exists
- `/manager/notifications` — route exists
- `/agent/notifications` — route exists
- `/admin/support/notifications` — route exists
- `/admin/notifications` — route exists (super admin)

---

## 6. Trigger Points — Where Notifications ARE Created

| Location | Event | Recipient | Channels |
|---|---|---|---|
| Paystack webhook (`charge.success`) | Payment confirmed | Student | In-app + Email |
| Paystack webhook (`charge.success`) | Booking confirmed | Landlord | In-app + Email + SMS |
| Paystack webhook (`needs_reconciliation`) | Payment under review | Student | In-app + Email |
| Payment verify route | Manual payment verification | Landlord | In-app + Email + SMS |
| Login rules (`login-rules.ts`) | Failed login | User | Email |
| Login rules (`login-rules.ts`) | Successful login from new device | User | Email |
| Login rules (`login-rules.ts`) | Account locked | User | Email |
| Saved searches cron | New matching property | Student | Email |
| Landlord notification (payout) | Payout settled | Landlord | In-app + Email + SMS |

---

## 7. Trigger Points — Where Notifications SHOULD Be Created But AREN'T

| Event | Should notify | Recipient | Currently |
|---|---|---|---|
| Booking created (hold) | Student + Landlord | Both | ❌ NOTHING |
| Property submitted for verification | VO + Landlord | Both | ❌ NOTHING |
| Property approved/rejected | Landlord | Landlord | ❌ NOTHING |
| Verification case assigned | VO | VO | ❌ NOTHING |
| Verification case approved/rejected | Student/Landlord | Both | ❌ NOTHING |
| Refund created | Student | Student | ❌ NOTHING |
| Refund completed | Student | Student | ❌ NOTHING |
| Dispute filed | Landlord + Finance Admin | Both | ❌ NOTHING |
| Dispute resolved | Student + Landlord | Both | ❌ NOTHING |
| Support ticket created | Support Staff | Staff | ❌ NOTHING |
| Support ticket reply | Student | Student | ❌ NOTHING |
| Support ticket resolved | Student | Student | ❌ NOTHING |
| Manager invitation | Manager | Manager | ❌ NOTHING |
| Manager revoked | Manager | Manager | ❌ NOTHING |
| Review submitted | Landlord | Landlord | ❌ NOTHING |
| Review response | Student | Student | ❌ NOTHING |
| Account suspended | User | User | ❌ NOTHING |
| Password changed | User | User | ❌ NOTHING (login-rules has it but only for suspicious logins) |
| Property published | Landlord | Landlord | ❌ NOTHING |
| Booking cancelled | Student | Student | ❌ NOTHING (landlord gets notified, student doesn't) |
| Booking expired | Student + Landlord | Both | ❌ NOTHING |
| Payout approved/rejected | Landlord | Landlord | ❌ NOTHING |
| Maintenance request created | Landlord | Landlord | ❌ NOTHING |

---

## 8. Issues Found

### Architecture issues
1. **No centralized notification service** — notifications are scattered across webhook, payment verify, login rules, and landlord-notifications. No single entry point.
2. **No notification preference checking** — `sendEmailNotification` doesn't check `notification_preferences` before sending. All emails are sent regardless of user preferences.
3. **No delivery tracking** — no record of whether an email was actually delivered. No retry mechanism.
4. **Polling instead of realtime** — notification bell polls every 30s. Supabase Realtime could push updates instantly.
5. **Push notifications non-functional** — `web-push` package not installed.

### Data model issues
6. **Limited notification types** — enum only has 6 types. Code uses `payout_update` which doesn't exist in the enum (would cause RPC error).
7. **No category field** — can't distinguish Critical vs Informational.
8. **No actor_user_id** — can't show "John booked your room" (only the action, not who did it).
9. **No entity tracking** — can't filter "show me all notifications for booking X".
10. **No expiration** — old notifications pile up forever.

### Template issues
11. **Only 6 templates** — need ~20+ for the full notification matrix.
12. **No plain-text versions** — templates are HTML-only.
13. **No role-aware templates** — same template used for all recipients.

### Missing trigger points
14. **25+ events don't notify** — booking creation, verification, refunds, disputes, tickets, delegation, reviews, maintenance — all missing.

---

## 9. What Works Well (Reuse These)

1. ✅ `create_notification` RPC with deduplication — solid foundation
2. ✅ `sendEmailNotification` fire-and-forget pattern — correct (non-blocking)
3. ✅ `resolveLandlordForBooking` — good pattern for recipient resolution
4. ✅ SMS service with Termii integration — functional (needs env var)
5. ✅ Notification bell with polling — works, just needs realtime upgrade
6. ✅ Notification preferences table — exists, just not checked
7. ✅ SMS categories — well-defined
8. ✅ `notification_preferences` auto-created on signup (trigger in migration 0002)
9. ✅ RLS on notifications table — users only see their own

---

## 10. Recommended Architecture

```
Business Action (API route/RPC)
    ↓
notify() — Centralized notification service
    ↓
    ├─ Check notification_preferences
    ├─ Resolve recipients by role
    ├─ Create in-app notification (create_notification RPC)
    ├─ Queue email (sendEmailNotification — fire-and-forget)
    ├─ Queue SMS (sendCriticalSmsToUser — for critical only)
    └─ Queue push (sendPushNotification — when available)
    ↓
    (All non-blocking — failures don't affect the business transaction)
```

The centralized `notify()` function would:
1. Accept: `{ event, recipients, title, body, href, category, metadata }`
2. Check each recipient's preferences
3. Create in-app notification via RPC
4. Send email if enabled
5. Send SMS if critical + phone available
6. Send push if enabled + subscription exists
7. Log delivery attempts

This replaces the scattered direct calls with a single entry point.
