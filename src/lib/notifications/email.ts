/**
 * Server-side helper to send an email notification.
 *
 * Phase 5 fix: the previous implementation called fetch("/api/notifications/send-email")
 * which is a route that DOES NOT EXIST. The call was wrapped in try/catch and silently
 * failed. Email delivery is actually handled by the notification worker
 * (/api/internal/notification-worker/route.ts + /api/cron/notification-worker/route.ts)
 * which uses the `resend` library directly with RESEND_API_KEY.
 *
 * This module is kept as a no-op stub for backward compatibility with any code
 * that imports sendEmailNotification. It does nothing — the worker is the
 * authoritative email delivery path.
 *
 * Required env vars (checked by the worker, not this stub):
 *   RESEND_API_KEY     — API key from resend.com (currently a placeholder)
 *   RESEND_FROM_EMAIL  — Verified sender address (not set)
 *
 * Status: EMAIL CHANNEL IS NOT OPERATIONAL. RESEND_API_KEY is a placeholder
 * ("re_test_placeholder"). The worker attempts to send via resend but the API
 * call fails. Outbox events are marked as "failed" after max retries.
 * To enable email: set a real RESEND_API_KEY + RESEND_FROM_EMAIL in Vercel env vars.
 */

import "server-only";

interface EmailNotificationParams {
  userId: string;
  type: string;
  title: string;
  body: string;
  href?: string;
}

/**
 * No-op stub. Email delivery is handled by the notification worker.
 * See /api/internal/notification-worker/route.ts and
 * /api/cron/notification-worker/route.ts.
 */
export async function sendEmailNotification(_params: EmailNotificationParams): Promise<void> {
  // Intentionally empty — the notification worker handles email delivery
  // via the resend library directly. This stub exists only for backward
  // compatibility with callers that import it.
  return;
}
