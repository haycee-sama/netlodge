/**
 * Server-side helper for email notification delivery.
 *
 * Phase 3: This module provides a configuration check so callers can
 * determine whether email is operational. The actual email sending is
 * handled by the notification worker which uses the `resend` library
 * directly.
 *
 * Configuration status:
 *   - RESEND_API_KEY must be set, start with "re_", and NOT be a placeholder
 *   - When properly configured, the worker sends emails automatically
 *   - When not configured, the worker silently skips email delivery
 *     (in-app notifications still work)
 *
 * To enable email:
 *   1. Get an API key from https://resend.com
 *   2. Set RESEND_API_KEY in Vercel → Project → Settings → Environment Variables
 *   3. Optionally set RESEND_FROM_EMAIL for a custom sender address
 *   4. No code changes needed — the worker checks configuration at runtime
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
 * Check if the Resend email provider is properly configured.
 * Returns false if the key is missing, too short, a placeholder, or
 * doesn't start with "re_" (the Resend key prefix).
 */
export function isEmailConfigured(): boolean {
  const key = process.env.RESEND_API_KEY;
  return !!(
    key &&
    key.length > 10 &&
    key.startsWith("re_") &&
    !key.includes("placeholder") &&
    !key.includes("test_placeholder")
  );
}

/**
 * No-op stub for backward compatibility. Email delivery is handled by the
 * notification worker. This function does nothing — it exists only so
 * existing callers that import it don't break.
 *
 * When RESEND_API_KEY is properly configured, the worker will send emails
 * automatically without any code changes.
 */
export async function sendEmailNotification(_params: EmailNotificationParams): Promise<void> {
  return;
}
