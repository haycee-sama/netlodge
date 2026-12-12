/**
 * Centralized notification service — single entry point for all
 * notification creation across the NetLodge platform.
 *
 * Replaces scattered direct create_notification RPC calls with a
 * unified notify() function that:
 *   1. Checks recipient's notification_preferences
 *   2. Creates in-app notification via create_notification RPC
 *   3. Sends email via sendEmailNotification (fire-and-forget)
 *   4. Sends SMS for critical events (fire-and-forget)
 *
 * All operations are non-blocking — notification failures NEVER
 * affect the business transaction that triggered them.
 *
 * Server-only. Never import from a client component.
 */

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { randomUUID } from "node:crypto";
import { sendEmailNotification } from "@/lib/notifications/email";
import { sendCriticalSmsToUser } from "@/lib/notifications/sms";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type NotificationCategory = "critical" | "action_required" | "informational" | "engagement";

export type NotificationType =
  | "booking_update" | "payment_update" | "verification_update"
  | "message" | "system" | "promotion"
  | "payout_update" | "dispute_update" | "security_alert"
  | "maintenance_update" | "delegation_update" | "property_update"
  | "review_update" | "support_update";

interface NotifyParams {
  /** Who should receive the notification */
  recipientIds: string[];
  /** Notification type (maps to the notification_type enum) */
  type: NotificationType;
  /** Short title */
  title: string;
  /** Longer body text */
  body: string;
  /** Action URL (e.g., /student/bookings/123) */
  href?: string;
  /** Priority category — determines which channels are used */
  category?: NotificationCategory;
  /** User ID of who triggered the notification (optional) */
  actorUserId?: string;
  /** Entity type for filtering (e.g., "booking", "property", "verification_case") */
  entityType?: string;
  /** Entity ID */
  entityId?: string;
}

// ---------------------------------------------------------------------------
// Preference checking
// ---------------------------------------------------------------------------

interface UserPreferences {
  email_enabled: boolean;
  sms_enabled: boolean;
  push_enabled: boolean;
  urgent_alerts: boolean;
}

async function getPreferences(userId: string): Promise<UserPreferences> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("notification_preferences")
      .select("email_enabled, sms_enabled, push_enabled, urgent_alerts")
      .eq("user_id", userId)
      .single();
    return data ?? { email_enabled: true, sms_enabled: false, push_enabled: true, urgent_alerts: true };
  } catch {
    // Default: email + push enabled, SMS disabled
    return { email_enabled: true, sms_enabled: false, push_enabled: true, urgent_alerts: true };
  }
}

// ---------------------------------------------------------------------------
// Central notify function
// ---------------------------------------------------------------------------

/**
 * Send a notification to one or more recipients.
 *
 * This is the ONLY function that should be called to create notifications.
 * It handles:
 *   - In-app notification (create_notification RPC with deduplication)
 *   - Email (sendEmailNotification — fire-and-forget)
 *   - SMS (only for critical category — fire-and-forget)
 *
 * All operations are non-blocking. If email/SMS fails, the in-app
 * notification is still created. If the in-app notification fails,
 * the business transaction is NOT affected.
 */
export async function notify(params: NotifyParams): Promise<void> {
  const {
    recipientIds,
    type,
    title,
    body,
    href,
    category = "informational",
    actorUserId,
    entityType,
    entityId,
  } = params;

  for (const recipientId of recipientIds) {
    try {
      // Don't notify yourself (unless it's a security alert)
      if (actorUserId && actorUserId === recipientId && type !== "security_alert") {
        continue;
      }

      const admin = createAdminClient();
      const prefs = await getPreferences(recipientId);

      // 1. Create in-app notification (always — preferences don't affect in-app)
      // The create_notification RPC has built-in deduplication (24h by type+title+href)
      const { error: notifError } = await admin.rpc("create_notification", {
        p_user_id: recipientId,
        p_type: type,
        p_title: title,
        p_body: body,
        p_href: href ?? null,
      });

      if (notifError) {
        console.error(`[notify] In-app notification failed for ${recipientId}:`, notifError.message);
        // Continue to email/SMS — don't let one failure block others
      }

      // 2. Send email if enabled AND (critical OR action_required OR prefs allow)
      const shouldEmail =
        prefs.email_enabled &&
        (category === "critical" || category === "action_required" || prefs.email_enabled);

      if (shouldEmail) {
        // Fire-and-forget — don't await
        sendEmailNotification({
          userId: recipientId,
          type,
          title,
          body,
          href,
        });
      }

      // 3. Send SMS for critical events only, if user has SMS enabled and phone
      if (category === "critical" && prefs.sms_enabled) {
        // Fire-and-forget — don't await
        sendCriticalSmsToUser(
          recipientId,
          `${title}: ${body.slice(0, 100)}`,
          "critical_alert",
          { type, title, entityType, entityId },
        ).catch(() => {
          // Non-fatal
        });
      }
    } catch (err) {
      console.error(`[notify] Error notifying ${recipientId}:`, err);
      // Non-blocking — continue to next recipient
    }
  }
}

// ---------------------------------------------------------------------------
// Convenience helpers for common notification patterns
// ---------------------------------------------------------------------------

/**
 * Notify a student about a booking event.
 */
export async function notifyStudent(
  studentId: string,
  type: NotificationType,
  title: string,
  body: string,
  href?: string,
  category: NotificationCategory = "informational",
): Promise<void> {
  await notify({
    recipientIds: [studentId],
    type,
    title,
    body,
    href,
    category,
    entityType: "booking",
  });
}

/**
 * Notify a landlord about a property or booking event.
 */
export async function notifyLandlord(
  landlordId: string,
  type: NotificationType,
  title: string,
  body: string,
  href?: string,
  category: NotificationCategory = "informational",
): Promise<void> {
  await notify({
    recipientIds: [landlordId],
    type,
    title,
    body,
    href,
    category,
    entityType: "property",
  });
}

/**
 * Notify verification officers about a new case.
 * Resolves all active VOs and notifies them.
 */
export async function notifyVerificationOfficers(
  title: string,
  body: string,
  href?: string,
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: officers } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "verification_officer");

    if (!officers || officers.length === 0) return;

    await notify({
      recipientIds: officers.map((o: any) => o.user_id),
      type: "verification_update",
      title,
      body,
      href,
      category: "action_required",
      entityType: "verification_case",
    });
  } catch (err) {
    console.error("[notifyVerificationOfficers] Error:", err);
  }
}

/**
 * Notify admins (finance_admin, super_admin) about a finance event.
 */
export async function notifyAdmins(
  type: NotificationType,
  title: string,
  body: string,
  href?: string,
  category: NotificationCategory = "action_required",
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: admins } = await admin
      .from("user_roles")
      .select("user_id")
      .in("role", ["finance_admin", "super_admin"]);

    if (!admins || admins.length === 0) return;

    await notify({
      recipientIds: admins.map((a: any) => a.user_id),
      type,
      title,
      body,
      href,
      category,
      entityType: "admin",
    });
  } catch (err) {
    console.error("[notifyAdmins] Error:", err);
  }
}

/**
 * Notify support staff about a new ticket.
 */
export async function notifySupportStaff(
  title: string,
  body: string,
  href?: string,
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: staff } = await admin
      .from("user_roles")
      .select("user_id")
      .in("role", ["support_staff", "super_admin"]);

    if (!staff || staff.length === 0) return;

    await notify({
      recipientIds: staff.map((s: any) => s.user_id),
      type: "support_update",
      title,
      body,
      href,
      category: "action_required",
      entityType: "support_ticket",
    });
  } catch (err) {
    console.error("[notifySupportStaff] Error:", err);
  }
}
