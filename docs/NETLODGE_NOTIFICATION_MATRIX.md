# NetLodge — Notification Matrix

**Date:** 2026-11-03

---

## Student Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| Registration successful | `auth.signUp` | ✅ | ✅ | Critical | /student | ❌ NOT IMPLEMENTED |
| Email verification required | `auth.signUp` | ✅ | ✅ | Critical | /auth/callback | ❌ NOT IMPLEMENTED |
| Password changed | `auth.passwordChange` | ✅ | ✅ | Critical | /student/security | ❌ NOT IMPLEMENTED |
| New login from new device | `login_rules.newDevice` | ✅ | ✅ | Critical | /student/security | ✅ EXISTS (login-rules.ts) |
| Account suspended | `admin.suspendUser` | ✅ | ✅ | Critical | — | ❌ NOT IMPLEMENTED |
| KYC verification result | `verification.review` | ✅ | ✅ | Critical | /student/kyc | ❌ NOT IMPLEMENTED |
| Booking created (hold) | `booking.create` | ✅ | ✅ | Action | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Booking confirmed | `payment.confirm` | ✅ | ✅ | Critical | /student/bookings/{id} | ✅ EXISTS (webhook) |
| Booking cancelled | `booking.cancel` | ✅ | ✅ | Critical | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Booking expired | `booking.expire` | ✅ | ✅ | Action | /student/bookings | ❌ NOT IMPLEMENTED |
| Hold expiring soon | `cron.holdExpiry` | ✅ | ✅ | Action | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Payment successful | `payment.confirm` | ✅ | ✅ | Critical | /student/payments | ✅ EXISTS (webhook) |
| Payment failed | `payment.fail` | ✅ | ✅ | Critical | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Refund initiated | `refund.create` | ✅ | ✅ | Critical | /student/payments | ❌ NOT IMPLEMENTED |
| Refund completed | `refund.complete` | ✅ | ✅ | Critical | /student/payments | ❌ NOT IMPLEMENTED |
| Receipt available | `payment.confirm` | ✅ | ✅ | Informational | /student/payments | ❌ NOT IMPLEMENTED |
| Check-in reminder | `cron.checkIn` | ✅ | ✅ | Action | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| New message from landlord | `message.send` | ✅ | Optional | Informational | /student/messages | ❌ NOT IMPLEMENTED |
| Review response received | `review.respond` | ✅ | Optional | Informational | /student/bookings | ❌ NOT IMPLEMENTED |
| Dispute filed | `dispute.create` | ✅ | ✅ | Action | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Dispute resolved | `dispute.resolve` | ✅ | ✅ | Critical | /student/bookings/{id} | ❌ NOT IMPLEMENTED |
| Support ticket replied | `ticket.reply` | ✅ | Optional | Informational | /student/support | ❌ NOT IMPLEMENTED |
| Support ticket resolved | `ticket.resolve` | ✅ | ✅ | Action | /student/support | ❌ NOT IMPLEMENTED |
| Saved property price change | `cron.savedSearch` | ✅ | Digest | Engagement | /properties/{slug} | ❌ NOT IMPLEMENTED |

## Landlord Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| Registration successful | `auth.signUp` | ✅ | ✅ | Critical | /landlord | ❌ NOT IMPLEMENTED |
| Verification submitted | `property.submit` | ✅ | ✅ | Action | /landlord/verification | ❌ NOT IMPLEMENTED |
| Verification approved | `verification.approve` | ✅ | ✅ | Critical | /landlord/properties | ❌ NOT IMPLEMENTED |
| Verification rejected | `verification.reject` | ✅ | ✅ | Critical | /landlord/verification | ❌ NOT IMPLEMENTED |
| Additional info requested | `verification.infoRequest` | ✅ | ✅ | Action | /landlord/verification | ❌ NOT IMPLEMENTED |
| Property published | `property.publish` | ✅ | ✅ | Informational | /landlord/properties/{id} | ❌ NOT IMPLEMENTED |
| New booking received | `booking.create` | ✅ | ✅ | Action | /landlord/bookings/{id} | ❌ NOT IMPLEMENTED |
| Booking payment confirmed | `payment.confirm` | ✅ | ✅ | Critical | /landlord/bookings/{id} | ✅ EXISTS (landlord-notifications.ts) |
| Booking cancelled by student | `booking.cancel` | ✅ | ✅ | Action | /landlord/bookings/{id} | ✅ EXISTS (landlord-notifications.ts) |
| Booking expired | `booking.expire` | ✅ | ✅ | Informational | /landlord/bookings | ❌ NOT IMPLEMENTED |
| Payment failed | `payment.fail` | ✅ | ✅ | Action | /landlord/bookings/{id} | ❌ NOT IMPLEMENTED |
| Refund initiated | `refund.create` | ✅ | ✅ | Action | /landlord/transactions | ❌ NOT IMPLEMENTED |
| Payout scheduled | `payout.schedule` | ✅ | ✅ | Informational | /landlord/payouts | ❌ NOT IMPLEMENTED |
| Payout settled | `payout.settle` | ✅ | ✅ | Critical | /landlord/payouts | ✅ EXISTS (landlord-notifications.ts) |
| Payout rejected | `payout.reject` | ✅ | ✅ | Critical | /landlord/payouts | ❌ NOT IMPLEMENTED |
| New student enquiry | `message.send` | ✅ | Optional | Informational | /landlord/messages | ❌ NOT IMPLEMENTED |
| New complaint/dispute | `dispute.create` | ✅ | ✅ | Action | /landlord/bookings/{id} | ❌ NOT IMPLEMENTED |
| Review submitted | `review.submit` | ✅ | Optional | Informational | /landlord/properties/{id} | ❌ NOT IMPLEMENTED |
| Upcoming tenant arrival | `cron.checkIn` | ✅ | ✅ | Action | /landlord/bookings/{id} | ❌ NOT IMPLEMENTED |

## Verification Officer Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| New KYC case assigned | `verification.assign` | ✅ | ✅ | Action | /admin/verification/queue | ❌ NOT IMPLEMENTED |
| New property case assigned | `property.submit` | ✅ | ✅ | Action | /admin/verification/queue | ❌ NOT IMPLEMENTED |
| New evidence submitted | `evidence.upload` | ✅ | Optional | Informational | /admin/verification/{caseId} | ❌ NOT IMPLEMENTED |
| Case escalated to admin | `verification.escalate` | ✅ | ✅ | Action | /admin/verification/{caseId} | ❌ NOT IMPLEMENTED |
| Case deadline approaching | `cron.verificationDeadline` | ✅ | ✅ | Action | /admin/verification/queue | ❌ NOT IMPLEMENTED |
| Case overdue | `cron.verificationOverdue` | ✅ | ✅ | Critical | /admin/verification/queue | ❌ NOT IMPLEMENTED |

## Admin Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| New landlord registration | `auth.signUp(landlord)` | ✅ | Optional | Informational | /admin/users | ❌ NOT IMPLEMENTED |
| New property awaiting review | `property.submit` | ✅ | Optional | Informational | /admin/verification/queue | ❌ NOT IMPLEMENTED |
| New escalation | `verification.escalate` | ✅ | ✅ | Action | /admin/verification/escalations | ❌ NOT IMPLEMENTED |
| Suspicious account activity | `fraud.detect` | ✅ | ✅ | Critical | /admin/security/fraud | ❌ NOT IMPLEMENTED |
| Payment verification failure | `payment.fail` | ✅ | ✅ | Critical | /admin/finance/payments | ❌ NOT IMPLEMENTED |
| Webhook processing failure | `webhook.fail` | ✅ | ✅ | Critical | /admin/system-health | ❌ NOT IMPLEMENTED |
| Email delivery failure | `email.fail` | ✅ | Optional | Action | /admin/system-health | ❌ NOT IMPLEMENTED |
| Reconciliation mismatch | `reconciliation.mismatch` | ✅ | ✅ | Action | /admin/finance/reconciliation | ❌ NOT IMPLEMENTED |

## Manager Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| Delegation invitation | `delegation.invite` | ✅ | ✅ | Action | /manager | ❌ NOT IMPLEMENTED |
| Delegation approved | `delegation.approve` | ✅ | ✅ | Critical | /manager | ❌ NOT IMPLEMENTED |
| Delegation revoked | `delegation.revoke` | ✅ | ✅ | Critical | — | ❌ NOT IMPLEMENTED |
| New booking on assigned property | `booking.create` | ✅ | Optional | Informational | /manager/bookings/{id} | ❌ NOT IMPLEMENTED |

## Agent Notifications

| Event | Trigger | In-app | Email | Priority | Action URL | Status |
|---|---|---|---|---|---|---|
| Referral registered | `referral.signup` | ✅ | Optional | Informational | /agent/referrals | ❌ NOT IMPLEMENTED |
| Commission earned | `commission.create` | ✅ | ✅ | Informational | /agent/referrals | ❌ NOT IMPLEMENTED |

---

## Summary

| Status | Count |
|---|---|
| ✅ EXISTS (working) | 7 |
| ❌ NOT IMPLEMENTED | 65+ |
| **Total events identified** | **72+** |
