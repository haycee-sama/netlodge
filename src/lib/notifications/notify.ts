/**
 * Central notification event producer.
 * Writes durable outbox events; channel delivery is performed asynchronously.
 * This module is server-only and must never be imported by client components.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export type NotificationCategory = "critical" | "action_required" | "informational" | "engagement";
export type NotificationType =
  | "booking_update" | "payment_update" | "verification_update" | "message"
  | "system" | "promotion" | "payout_update" | "dispute_update" | "payment_success" | "payment_failure" | "booking_confirmation" | "booking_cancellation"
  | "security_alert" | "maintenance_update" | "delegation_update"
  | "property_update" | "review_update" | "support_update" | "payment_late_success"
  | "refund.requested" | "refund.approved" | "refund.rejected" | "refund.processed" | "refund.failed"
  | "payout_settlement" | "assignment.created" | "assignment.approved" | "assignment.revoked"
  | "maintenance_update" | "complaint_update" | "inspection_update" | "team_task_update";

export interface NotifyParams {
  recipientIds?: string[];
  /** Legacy webhook compatibility: a single recipient. */
  user_id?: string;
  type: NotificationType;
  title: string;
  body?: string;
  /** Legacy webhook compatibility. */
  message?: string;
  href?: string;
  metadata?: Record<string, unknown>;
  category?: NotificationCategory;
  actorUserId?: string;
  entityType?: string;
  entityId?: string;
}

function safeHref(value?: string): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) return null;
  return value.slice(0, 500);
}

export async function notify(params: NotifyParams): Promise<void> {
  const recipients = [...new Set([
    ...(params.recipientIds ?? []),
    ...(params.user_id ? [params.user_id] : []),
  ].filter((id): id is string => typeof id === "string" && id.length > 0))];
  if (!recipients.length) return;

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    console.error("[notify] Notification database client is unavailable.");
    return;
  }

  const body = (params.body ?? params.message ?? "You have a new NetLodge update.").slice(0, 5000);
  const href = safeHref(params.href);
  const category = params.category ?? "informational";

  for (const recipientId of recipients) {
    if (params.actorUserId === recipientId && params.type !== "security_alert") continue;
    try {
      const { error } = await admin.from("notification_outbox").insert({
        event_type: params.type,
        resource_type: params.entityType ?? "notification",
        resource_id: params.entityId ?? randomUUID(),
        recipient_id: recipientId,
        payload: {
          title: params.title.slice(0, 200),
          message: body,
          href,
          category,
          actor_user_id: params.actorUserId ?? null,
          metadata: params.metadata ?? {},
        },
      });
      if (error) console.error("[notify] Could not enqueue notification:", error.code ?? "database_error");
    } catch (error) {
      console.error("[notify] Notification enqueue failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
    }
  }
}

export async function notifyStudent(studentId: string, type: NotificationType, title: string, body: string, href?: string, category: NotificationCategory = "informational") {
  return notify({ recipientIds: [studentId], type, title, body, href, category, entityType: "notification" });
}

export async function notifyLandlord(landlordId: string, type: NotificationType, title: string, body: string, href?: string, category: NotificationCategory = "informational") {
  return notify({ recipientIds: [landlordId], type, title, body, href, category, entityType: "notification" });
}

export async function notifyVerificationOfficers(caseId: string, title: string, body: string, href?: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("verification_case_assignments")
      .select("reviewer_id").eq("verification_case_id", caseId);
    if (error) throw error;
    await notify({
      recipientIds: [...new Set((data ?? []).map((row) => row.reviewer_id))],
      type: "verification_update", title, body, href,
      category: "action_required", entityType: "verification_case", entityId: caseId,
    });
  } catch (error) {
    console.error("[notifyVerificationOfficers] Recipient lookup failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
  }
}

export async function notifyAdmins(type: NotificationType, title: string, body: string, href?: string, category: NotificationCategory = "action_required"): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("user_roles")
      .select("user_id, roles!inner(name)")
      .in("roles.name", ["finance_admin", "super_admin", "root_admin"]).eq("status", "active");
    if (error) throw error;
    await notify({ recipientIds: (data ?? []).map((row) => row.user_id), type, title, body, href, category, entityType: "admin" });
  } catch (error) {
    console.error("[notifyAdmins] Recipient lookup failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
  }
}

export async function notifySupportStaff(ticketId: string, title: string, body: string, href?: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: ticket, error: ticketError } = await admin.from("support_tickets")
      .select("assigned_to").eq("id", ticketId).maybeSingle();
    if (ticketError) throw ticketError;
    if (!ticket) return;
    let recipientIds: string[] = [];
    if (ticket.assigned_to) {
      recipientIds = [ticket.assigned_to];
    } else {
      const { data, error } = await admin.from("user_roles")
        .select("user_id, roles!inner(name)")
        .in("roles.name", ["support_staff", "support_admin", "super_admin", "root_admin"])
        .eq("status", "active");
      if (error) throw error;
      recipientIds = (data ?? []).map((row) => row.user_id);
    }
    await notify({
      recipientIds, type: "support_update", title, body, href,
      category: "action_required", entityType: "support_ticket", entityId: ticketId,
    });
  } catch (error) {
    console.error("[notifySupportStaff] Recipient lookup failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
  }
}

/** Notify every current owner after a delegated listing/inventory change. */
export async function notifyPropertyOwners(
  propertyId: string,
  title: string,
  body: string,
  href = "/landlord/properties",
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("property_ownerships")
      .select("landlord_user_id").eq("property_id", propertyId);
    if (error) throw error;
    await notify({
      recipientIds: [...new Set((data ?? []).map((row) => row.landlord_user_id))],
      type: "property_update",
      title,
      body,
      href,
      category: "action_required",
      entityType: "property",
      entityId: propertyId,
    });
  } catch (error) {
    console.error("[notifyPropertyOwners] Owner lookup failed:", error instanceof Error ? error.message.slice(0, 200) : "unknown_error");
  }
}
