# NetLodge — Notification Architecture

**Date:** 2026-11-03

---

## Overview

Centralized event-driven notification system with in-app, email, SMS, and push channels. Built on existing infrastructure (create_notification RPC, notification_preferences table, Resend email, Termii SMS).

## Architecture

```
Business Action (API route / RPC / webhook)
         ↓
    notify() — Central notification hub
         ↓
    ┌─────┴──────┬──────────┬──────────┐
    ↓            ↓          ↓          ↓
create_notification  sendEmail   sendSMS    sendPush
   RPC (in-app)    (Resend)   (Termii)   (web-push)
         ↓            ↓          ↓          ↓
    notifications  delivery    sms_log   push_subscriptions
    table          log (new)  table      table
```

### Key Principles
1. **Fire-and-forget**: Notification failures never block business transactions
2. **Preference-aware**: Check notification_preferences before sending email/SMS
3. **Deduplicated**: create_notification RPC dedupes within 24h by type+title+href
4. **Role-aware**: Recipient resolution based on the event type (student, landlord, VO, admin)
5. **Centralized**: Single `notify()` entry point — no scattered direct RPC calls

---

## Notification Service API

```typescript
// src/lib/notifications/notify.ts

interface NotifyParams {
  event: NotificationEvent;      // e.g., "booking.created"
  recipientIds: string[];        // resolved by the caller
  title: string;
  body: string;
  href?: string;                 // action URL
  category?: NotificationCategory; // critical | action_required | informational | engagement
  metadata?: Record<string, unknown>;
  skipEmail?: boolean;           // override preferences (e.g., for non-critical)
}

async function notify(params: NotifyParams): Promise<void>
```

### Notification Events

```typescript
type NotificationEvent =
  // Booking
  | "booking.created" | "booking.confirmed" | "booking.cancelled"
  | "booking.expired" | "booking.hold_expiring"
  // Payment
  | "payment.success" | "payment.failed" | "payment.pending"
  | "refund.initiated" | "refund.completed" | "refund.failed"
  // Verification
  | "verification.submitted" | "verification.approved"
  | "verification.rejected" | "verification.info_requested"
  | "verification.assigned" | "verification.escalated"
  // Property
  | "property.submitted" | "property.approved" | "property.rejected"
  | "property.published" | "property.suspended"
  // Payout
  | "payout.scheduled" | "payout.settled" | "payout.rejected"
  // Dispute
  | "dispute.filed" | "dispute.resolved" | "dispute.updated"
  // Support
  | "ticket.created" | "ticket.replied" | "ticket.resolved"
  // Messaging
  | "message.received"
  // Review
  | "review.submitted" | "review.responded"
  // Delegation
  | "delegation.invited" | "delegation.approved" | "delegation.revoked"
  // Maintenance
  | "maintenance.created" | "maintenance.updated"
  // Security
  | "security.login_alert" | "security.password_changed"
  | "security.account_suspended" | "security.account_restored"
  // System
  | "system.announcement";
```

---

## Channel Strategy

| Category | In-app | Email | SMS | Push |
|---|---|---|---|---|
| Critical (payment, security, suspension) | ✅ Always | ✅ Always | ✅ If phone | ✅ If subscribed |
| Action required (booking approval, KYC) | ✅ Always | ✅ If enabled | ❌ | ✅ If subscribed |
| Informational (status changes, updates) | ✅ Always | ✅ If enabled | ❌ | ❌ |
| Engagement (saved search, price change) | ✅ If enabled | ✅ If digest | ❌ | ❌ |

---

## Database Changes Required

### Migration 0061: Expand notification_type enum + add columns

```sql
-- Add missing notification types
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'payout_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'dispute_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'security_alert';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'maintenance_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'delegation_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'property_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'review_update';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'support_update';

-- Add columns to notifications table
ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES profiles(id),
  ADD COLUMN IF NOT EXISTS category text DEFAULT 'informational',
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS metadata jsonb DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS read_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- Index for entity-based queries
CREATE INDEX IF NOT EXISTS idx_notifications_entity
  ON notifications(entity_type, entity_id);

-- Index for expiration cleanup
CREATE INDEX IF NOT EXISTS idx_notifications_expires
  ON notifications(expires_at) WHERE expires_at IS NOT NULL;
```

### Notification preferences expansion

```sql
ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS booking_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS payment_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS verification_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS property_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS messaging_notifications boolean DEFAULT true,
  ADD COLUMN IF NOT EXISTS marketing_notifications boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS digest_frequency text DEFAULT 'instant';
```

---

## Implementation Plan

### Phase 1: Centralized notify() service
Create `src/lib/notifications/notify.ts` with:
- `notify()` function accepting NotifyParams
- Preference checking per recipient
- In-app + email + SMS + push dispatch
- Error handling (fire-and-forget)

### Phase 2: Wire trigger points
Add `notify()` calls to:
- Booking creation (property-service.ts)
- Verification review (verification API routes)
- Property submission (landlord-service.ts)
- Refund creation (finance API routes)
- Dispute creation/transition
- Support ticket creation/reply
- Manager delegation
- Review submission
- Maintenance request

### Phase 3: Notification bell upgrade
- Replace 30s polling with Supabase Realtime subscription
- Add category filtering
- Add "mark as read" on click

### Phase 4: Email templates
Create templates for all notification events using the existing design system.

### Phase 5: Scheduled reminders
- Vercel Cron for booking hold expiry reminders
- Vercel Cron for check-in reminders
- Vercel Cron for verification deadline alerts
