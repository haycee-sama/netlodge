import "server-only";

import { serviceClient } from "@/lib/api/service-client";
import { getSiteUrl } from "@/lib/config/site";
import { normalizeNigerianPhone, sendResendEmail, sendTermiiSms, sendMailjetEmail, sendNineBitsSms } from "./providers";
import { renderEmailBody, renderNotificationTemplate, templateCodeForEvent, type NotificationTemplate } from "./templates";

type Channel = "in_app" | "email" | "sms";
type Payload = Record<string, unknown>;
type ClaimedOutbox = {
  id: string; event_type: string; resource_type: string; resource_id: string;
  recipient_id: string; payload: unknown; attempt_count: number;
};
type ClaimedDelivery = {
  id: string; outbox_event_id: string; recipient_id: string; channel: Channel;
  provider: string | null; attempts: number; metadata: Record<string, unknown> | null;
};

const MAX_ATTEMPTS = 5;
const selectedEmailProvider = () => process.env.EMAIL_PROVIDER === "resend" ? "resend" : "mailjet";
const selectedSmsProvider = () => process.env.SMS_PROVIDER === "termii" ? "termii" : "9bits";

class DeliveryError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly outcomeUnknown = false) { super(message); }
}
const EMAIL_EVENTS = new Set([
  "booking_update", "payment_update", "payment_late_success", "verification_update",
  "payout_update", "dispute_update", "delegation_update", "property_update",
  "support_update", "security_alert", "maintenance_update", "payment_success", "payment_failure",
  "booking_confirmation", "booking_cancellation", "payout_settlement", "dispute_update",
  "booking.created", "booking.cancelled", "payment.success", "payment.failed", "payment_success",
  "refund.requested", "refund.approved", "refund.rejected", "refund.processed", "refund.failed", "refund_update", "verification.approved",
  "verification.rejected", "support.ticket.created", "support.ticket.assigned", "support.ticket.reassigned",
  "support.ticket.responded", "support.ticket.escalated", "support.ticket.resolved", "support.ticket.closed",
  "support.ticket.reopened", "maintenance_update", "complaint_update", "inspection_update", "team_task_update",
  "assignment.created", "assignment.approved", "assignment.revoked", "verification.case.assigned",
  "verification.case.reassigned", "message.sent", "review.submitted", "review.responded", "review.moderated",
  "review.reported", "finance.allocated", "risk.flag.created", "risk.flag.investigated", "risk.flag.escalated",
  "risk.flag.resolved", "risk.flag.dismissed", "config.submitted", "payout.requested",
  "payout.approved", "payout.failed",
]);
const SMS_EVENTS = new Set([
  // SMS is reserved for specific critical outcomes; broad update categories
  // are intentionally excluded to prevent notification noise.
  "payment_late_success", "payment_success", "payment_failure", "security_alert",
  "booking_confirmation", "booking_cancellation", "booking.cancelled", "payment.failed", "payment.success",
  "payout_settlement", "payout.processed", "payout_update", "refund.processed",
  "verification_update", "verification.approved", "verification.rejected", "refund.failed",
]);

export async function runNotificationWorker(batchSize = 20) {
  const svc = serviceClient() as any;
  const bounded = Math.max(1, Math.min(50, Math.floor(batchSize) || 20));
  const recovery = await svc.rpc("recover_stalled_outbox_events");
  if (recovery.error) throw new Error("Could not recover stalled notification events");

  const claim = await svc.rpc("claim_outbox_events", {
    p_limit: bounded,
    p_lease_seconds: 120,
  });
  if (claim.error) throw new Error("Could not claim notification events");

  const outboxEvents: ClaimedOutbox[] = Array.isArray(claim.data) ? claim.data : [];
  let queued = 0;
  let failed = 0;
  for (const event of outboxEvents) {
    try {
      await initializeEventChannels(svc, event);
      const completed = await svc.rpc("complete_outbox_event", { p_event_id: event.id });
      if (completed.error) throw completed.error;
      queued++;
    } catch (error) {
      failed++;
      await svc.rpc("fail_outbox_event", {
        p_event_id: event.id,
        p_error_message: safeError(error),
        p_max_attempts: MAX_ATTEMPTS,
      });
    }
  }

  const deliveryClaim = await svc.rpc("claim_notification_delivery_logs", {
    p_limit: bounded * 3,
    p_lease_seconds: 120,
  });
  if (deliveryClaim.error) throw new Error("Could not claim channel delivery records");
  const deliveries: ClaimedDelivery[] = Array.isArray(deliveryClaim.data) ? deliveryClaim.data : [];
  let sent = 0;
  let skipped = 0;
  let retrying = 0;
  let channelFailures = 0;
  for (const delivery of deliveries) {
    const outcome = await deliverChannel(svc, delivery);
    if (outcome === "sent") sent++;
    else if (outcome === "skipped") skipped++;
    else if (outcome === "failed") channelFailures++;
    else retrying++;
  }

  return {
    claimed_events: outboxEvents.length,
    events_queued: queued,
    event_failures: failed,
    claimed_channels: deliveries.length,
    channels_sent: sent,
    channels_skipped: skipped,
    channels_retrying: retrying,
    channels_failed: channelFailures,
  };
}

async function initializeEventChannels(svc: any, event: ClaimedOutbox) {
  const payload = asObject(event.payload);
  let title = stringValue(payload.title, "NetLodge update").slice(0, 200);
  let body = stringValue(payload.message ?? payload.body, "You have a new NetLodge update.").slice(0, 5000);
  const templateCode = templateCodeForEvent(event.event_type);
  if (templateCode) {
    const { data: template, error: templateError } = await svc.from("notification_templates")
      .select("code,channel,subject,body_template,is_active")
      .eq("code", templateCode).eq("channel", "in_app").eq("is_active", true)
      .maybeSingle();
    if (templateError) throw templateError;
    if (template) {
      const rendered = renderNotificationTemplate(template as NotificationTemplate, { ...payload, ...asObject(payload.metadata) });
      title = rendered.subject || title;
      body = rendered.body || body;
    }
  }
  const href = safeHref(payload.href);

  const { data: profile, error: profileError } = await svc.from("profiles")
    .select("id, email, phone, account_status")
    .eq("id", event.recipient_id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new Error("Notification recipient does not exist");

  const category = effectiveCategory(event.event_type, payload.category);
  const inactive = ["suspended", "deactivated", "banned"].includes(profile.account_status) && event.event_type !== "security_alert";
  const authorization = inactive
    ? { allowed: false, reason: "recipient_account_inactive" }
    : await validateRecipientScope(svc, event.recipient_id, event.event_type, event.resource_type, event.resource_id);
  if (!authorization.allowed) {
    const skipped = [
      { channel: "in_app", provider: "netlodge" },
      { channel: "email", provider: selectedEmailProvider() },
      { channel: "sms", provider: selectedSmsProvider() },
    ].map((entry) => ({
      outbox_event_id: event.id,
      recipient_id: event.recipient_id,
      channel: entry.channel,
      status: "skipped",
      provider: entry.provider,
      failure_code: authorization.reason,
      failure_message: authorization.reason,
      metadata: { event_type: event.event_type, category },
    }));
    const { error } = await svc.from("notification_delivery_logs")
      .upsert(skipped, { onConflict: "outbox_event_id,channel", ignoreDuplicates: true });
    if (error) throw error;
    const { error: cancelError } = await svc.from("notification_delivery_logs")
      .update({ status: "skipped", lease_expires_at: null, next_retry_at: null,
        failure_code: authorization.reason, failure_message: authorization.reason,
        updated_at: new Date().toISOString() })
      .eq("outbox_event_id", event.id).in("status", ["pending", "failed"]);
    if (cancelError) throw cancelError;
    return;
  }

  const { data: prefs, error: prefsError } = await svc.from("notification_preferences")
    .select("email_enabled, sms_enabled, sms_consent_at, push_enabled")
    .eq("user_id", event.recipient_id)
    .maybeSingle();
  if (prefsError) throw prefsError;

  const channels: Array<{ channel: Channel; status: string; provider: string | null; reason?: string }> = [
    { channel: "in_app", status: "pending", provider: "netlodge" },
    {
      channel: "email",
      status: prefs?.email_enabled === false || !EMAIL_EVENTS.has(event.event_type) ? "skipped" : "pending",
      provider: selectedEmailProvider(),
      reason: prefs?.email_enabled === false ? "user_preference_disabled" : !EMAIL_EVENTS.has(event.event_type) ? "event_not_eligible" : undefined,
    },
    {
      channel: "sms",
      status: prefs?.sms_enabled !== true || !prefs?.sms_consent_at || category !== "critical" || !SMS_EVENTS.has(event.event_type) ? "skipped" : "pending",
      provider: selectedSmsProvider(),
      reason: prefs?.sms_enabled !== true || !prefs?.sms_consent_at ? "explicit_sms_opt_in_required" : category !== "critical" || !SMS_EVENTS.has(event.event_type) ? "event_not_eligible" : undefined,
    },
  ];

  // In-app is inserted first and protected by a unique event/recipient index.
  const inbox = await svc.from("notifications").insert({
    user_id: event.recipient_id,
    type: event.event_type,
    title,
    body,
    data: {
      outbox_event_id: event.id,
      resource_type: event.resource_type,
      resource_id: event.resource_id,
      href,
    },
  });
  if (inbox.error && !(inbox.error.code === "23505" && inbox.error.message?.includes("notifications_outbox_event_id_uidx"))) throw inbox.error;

  const records = channels.map((entry) => ({
    outbox_event_id: event.id,
    recipient_id: event.recipient_id,
    channel: entry.channel,
    status: entry.channel === "in_app" ? "sent" : entry.status,
    provider: entry.provider,
    sent_at: entry.channel === "in_app" ? new Date().toISOString() : null,
    failure_code: entry.reason ?? null,
    failure_message: entry.reason ?? null,
    metadata: { event_type: event.event_type, category },
  }));

  const ledger = await svc.from("notification_delivery_logs")
    .upsert(records, { onConflict: "outbox_event_id,channel", ignoreDuplicates: true });
  if (ledger.error) throw ledger.error;
}

async function deliverChannel(svc: any, delivery: ClaimedDelivery): Promise<"sent" | "skipped" | "retry" | "failed"> {
  let providerAccepted = false;
  try {
    const [{ data: profile, error: profileError }, { data: prefs, error: prefsError }, { data: outbox, error: outboxError }] = await Promise.all([
      svc.from("profiles").select("id,email,phone,phone_verified_at,account_status").eq("id", delivery.recipient_id).maybeSingle(),
      svc.from("notification_preferences").select("email_enabled,sms_enabled,sms_consent_at").eq("user_id", delivery.recipient_id).maybeSingle(),
      svc.from("notification_outbox").select("event_type,payload,resource_type,resource_id").eq("id", delivery.outbox_event_id).maybeSingle(),
    ]);
    if (profileError || prefsError || outboxError) throw profileError ?? prefsError ?? outboxError;
    if (!profile || !outbox) return await finishSkipped(svc, delivery.id, "recipient_or_event_missing");
    if (["suspended", "deactivated", "banned"].includes(profile.account_status) && outbox.event_type !== "security_alert") return await finishSkipped(svc, delivery.id, "recipient_account_inactive");
    const authorization = await validateRecipientScope(svc, delivery.recipient_id, outbox.event_type, outbox.resource_type, outbox.resource_id);
    if (!authorization.allowed) return await finishSkipped(svc, delivery.id, authorization.reason);

    const payload = asObject(outbox.payload);
    const title = stringValue(payload.title, "NetLodge update").slice(0, 200);
    const body = stringValue(payload.message ?? payload.body, "You have a new NetLodge update.").slice(0, 5000);
    const href = safeHref(payload.href);
    if (delivery.channel === "email") {
      if (prefs?.email_enabled === false) return await finishSkipped(svc, delivery.id, "user_preference_disabled");
      if (!profile.email) return await finishSkipped(svc, delivery.id, "email_address_missing");
      const templateCode = templateCodeForEvent(outbox.event_type);
      let emailSubject = title;
      let emailBody = body;
      if (templateCode) {
        const { data: template, error: templateError } = await svc.from("notification_templates")
          .select("code,channel,subject,body_template,is_active")
          .eq("code", templateCode).eq("channel", "email").eq("is_active", true)
          .maybeSingle();
        if (templateError) throw templateError;
        if (template) {
          const values = { ...payload, ...asObject(payload.metadata) };
          const rendered = renderNotificationTemplate(template as NotificationTemplate, values);
          emailSubject = rendered.subject || title;
          emailBody = rendered.body || body;
        }
      }
      const html = `<div>${renderEmailBody(emailBody)}</div>${href ? `<p><a href="${escapeHtml(new URL(href, getSiteUrl()).toString())}">View in NetLodge</a></p>` : ""}<hr><small>Automated notification from NetLodge.</small>`;
      const emailProvider = delivery.provider === "resend" ? "resend" : selectedEmailProvider();
      const result = emailProvider === "resend"
        ? await sendResendEmail({ apiKey: process.env.RESEND_API_KEY, from: process.env.RESEND_FROM_EMAIL, to: profile.email, subject: emailSubject, html, idempotencyKey: `${delivery.outbox_event_id}-email` })
        : await sendMailjetEmail({ apiKey: process.env.MAILJET_API_KEY, secretKey: process.env.MAILJET_SECRET_KEY, from: process.env.MAILJET_FROM_EMAIL, to: profile.email, subject: emailSubject, html, idempotencyKey: `${delivery.outbox_event_id}-email` });
      if (result.status === "skipped") return await finishSkipped(svc, delivery.id, result.reason);
      if (result.status === "retry") throw new DeliveryError(result.errorCode, true);
      if (result.status === "failed") throw new DeliveryError(result.errorCode, false);
      if (result.status === "unknown") throw new DeliveryError(result.errorCode, false, true);
      providerAccepted = true;
      await markSent(svc, delivery.id, emailProvider, result.messageId);
      return "sent";
    }

    if (delivery.channel === "sms") {
      if (prefs?.sms_enabled !== true || !prefs?.sms_consent_at) return await finishSkipped(svc, delivery.id, "explicit_sms_opt_in_required");
      if (!SMS_EVENTS.has(outbox.event_type) || effectiveCategory(outbox.event_type, payload.category) !== "critical") {
        return await finishSkipped(svc, delivery.id, "event_not_eligible");
      }
      const phone = normalizeNigerianPhone(profile.phone);
      if (!phone || !profile.phone_verified_at) return await finishSkipped(svc, delivery.id, "verified_nigerian_phone_required");
      const smsProvider = delivery.provider === "termii" ? "termii" : selectedSmsProvider();
      if (smsProvider === "9bits" && process.env.NINEBITS_SMS_ENABLED !== "true") return await finishSkipped(svc, delivery.id, "ninebits_sms_not_enabled");
      const message = `NetLodge: ${title}. ${body}`;
      const result = smsProvider === "termii"
        ? await sendTermiiSms({ apiKey: process.env.TERMII_API_KEY, senderId: process.env.TERMII_SENDER_ID, to: phone, message })
        : await sendNineBitsSms({ token: process.env.NINEBITS_TOKEN, senderId: process.env.NINEBITS_SMS_SENDER_ID, to: phone, message, idempotencyKey: `${delivery.outbox_event_id}-sms` });
      if (result.status === "skipped") return await finishSkipped(svc, delivery.id, result.reason);
      if (result.status === "retry") throw new DeliveryError(result.errorCode, true);
      if (result.status === "failed") throw new DeliveryError(result.errorCode, false);
      if (result.status === "unknown") throw new DeliveryError(result.errorCode, false, true);
      providerAccepted = true;
      await markSent(svc, delivery.id, smsProvider, result.messageId);
      return "sent";
    }

    return await finishSkipped(svc, delivery.id, "unsupported_channel");
  } catch (error) {
    const message = safeError(error);
    const attempt = delivery.attempts;
    const deliveryError = error instanceof DeliveryError ? error : null;
    const outcomeUnknown = deliveryError?.outcomeUnknown === true || (delivery.channel === "sms" && providerAccepted);
    const retryable = deliveryError ? deliveryError.retryable : delivery.channel !== "sms";
    const terminal = attempt >= MAX_ATTEMPTS || outcomeUnknown || !retryable;
    const delaySeconds = Math.min(3600, 30 * (2 ** Math.max(0, attempt - 1)));
    const nextRetry = terminal ? null : new Date(Date.now() + delaySeconds * 1000).toISOString();
    await svc.from("notification_delivery_logs").update({
      status: "failed",
      lease_expires_at: null,
      next_retry_at: nextRetry,
      failure_code: outcomeUnknown ? "provider_outcome_unknown" : retryable ? "provider_error" : "provider_rejected",
      failure_message: outcomeUnknown ? "Provider outcome is unknown. Reconcile with the provider before retrying." : message,
      last_error_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", delivery.id).eq("status", "processing");
    return terminal ? "failed" : "retry";

  }
}

async function markSent(svc: any, id: string, provider: string, messageId: string) {
  const { error } = await svc.from("notification_delivery_logs").update({
    status: "sent", provider, provider_message_id: messageId,
    sent_at: new Date().toISOString(), lease_expires_at: null,
    next_retry_at: null, failure_code: null, failure_message: null,
    updated_at: new Date().toISOString(),
  }).eq("id", id).eq("status", "processing");
  if (error) throw error;
}

async function finishSkipped(svc: any, id: string, reason: string): Promise<"skipped"> {
  const { error } = await svc.from("notification_delivery_logs").update({
    status: "skipped", lease_expires_at: null, next_retry_at: null,
    failure_code: reason, failure_message: reason, updated_at: new Date().toISOString(),
  }).eq("id", id).eq("status", "processing");
  if (error) throw error;
  return "skipped";
}

async function validateRecipientScope(
  svc: any,
  recipientId: string,
  eventType: string,
  resourceType: string,
  resourceId: string,
): Promise<{ allowed: boolean; reason: string }> {
  const now = new Date().toISOString();
  const isAssignmentEvent = /^assignment\./.test(eventType) || /delegation/.test(eventType);
  const { data: roleRows, error: roleError } = await svc.from("user_roles")
    .select("roles!inner(name)")
    .eq("user_id", recipientId)
    .eq("status", "active")
    .is("revoked_at", null)
    .or(`expires_at.is.null,expires_at.gt.${now}`);
  if (roleError) throw roleError;
  const roles = (roleRows ?? []).map((row: any) => row.roles?.name).filter(Boolean);
  const isFinanceAdmin = roles.some((role: string) => ["finance_admin", "super_admin", "root_admin"].includes(role));
  const hasAgentPermission = async (propertyId: string, permission: string): Promise<boolean> => {
    const { data, error } = await svc.rpc("has_agent_assignment_permission", {
      p_user: recipientId, p_property_id: propertyId, p_permission_code: permission,
    });
    if (error) throw error;
    return data === true;
  };

  if (resourceType === "admin" && !isFinanceAdmin) {
    return { allowed: false, reason: "administrator_role_inactive" };
  }

  if (resourceType === "risk_flag") {
    const { data: flag, error } = await svc.from("risk_flags")
      .select("assigned_to").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!flag) return { allowed: false, reason: "risk_flag_missing" };
    const { data: canRead, error: readError } = await svc.rpc("has_permission", {
      p_user: recipientId, p_permission: "risk.flags.read",
    });
    if (readError) throw readError;
    if (canRead !== true) return { allowed: false, reason: "risk_permission_inactive" };
    if (flag.assigned_to === recipientId) {
      return { allowed: true, reason: "assigned_risk_investigator" };
    }
    const { data: canManageAll, error: manageError } = await svc.rpc("has_permission", {
      p_user: recipientId, p_permission: "risk.flags.manage_all",
    });
    if (manageError) throw manageError;
    return canManageAll === true
      ? { allowed: true, reason: "risk_supervisor" }
      : { allowed: false, reason: "risk_flag_assignment_or_supervisor_required" };
  }

  if (resourceType === "platform_config") {
    const { data: canManage, error } = await svc.rpc("has_permission", {
      p_user: recipientId, p_permission: "admin.platform.settings.manage",
    });
    if (error) throw error;
    return canManage === true
      ? { allowed: true, reason: "platform_configuration_admin" }
      : { allowed: false, reason: "platform_configuration_permission_required" };
  }

  if (resourceType === "review_report") {
    const { data: report, error } = await svc.from("review_reports")
      .select("id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!report) return { allowed: false, reason: "review_report_missing" };
    const { data: canModerate, error: permissionError } = await svc.rpc("has_permission", {
      p_user: recipientId, p_permission: "admin.reviews.moderate",
    });
    if (permissionError) throw permissionError;
    return canModerate === true
      ? { allowed: true, reason: "review_moderation_permission" }
      : { allowed: false, reason: "review_moderation_permission_required" };
  }

  if (resourceType === "notification") {
    // Generic notifications are created only by trusted server-side producers
    // that explicitly resolve the recipient. The recipient profile was checked
    // before this scope validation; no resource record exists to join here.
    return { allowed: true, reason: "explicit_server_selected_recipient" };
  }

  if (resourceType === "payment_attempt") {
    const { data: payment, error } = await svc.from("payment_attempts")
      .select("student_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    return payment?.student_id === recipientId
      ? { allowed: true, reason: "payment_owner" }
      : { allowed: false, reason: "payment_recipient_mismatch" };
  }

  if (resourceType === "booking") {
    const { data: booking, error } = await svc.from("bookings")
      .select("student_id,property_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!booking) return { allowed: false, reason: "booking_scope_missing" };
    if (booking.student_id === recipientId) return { allowed: true, reason: "booking_student" };

    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", booking.property_id)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    if (owner) return { allowed: true, reason: "booking_property_owner" };

    if (!roles.includes("agent")) return { allowed: false, reason: "booking_recipient_mismatch" };
    const { data: assignment, error: assignmentError } = await svc.from("property_agent_assignments")
      .select("id,scope").eq("agent_user_id", recipientId).eq("property_id", booking.property_id)
      .eq("status", "approved").is("revoked_at", null).lte("starts_at", now)
      .or(`expires_at.is.null,expires_at.gt.${now}`).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment) return { allowed: false, reason: "agent_delegation_inactive" };
    if (!["property_manager", "full_authorized_manager"].includes(assignment.scope)) {
      return { allowed: false, reason: "agent_scope_insufficient" };
    }
    if (!await hasAgentPermission(booking.property_id, "agent.bookings.read_assigned")) {
      return { allowed: false, reason: "agent_booking_permission_inactive" };
    }
    return { allowed: true, reason: "active_booking_delegation" };
  }

  if (resourceType === "property") {
    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", resourceId)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    if (owner) return { allowed: true, reason: "property_owner" };
    if (isAssignmentEvent) {
      const { data: party, error: partyError } = await svc.from("property_agent_assignments")
        .select("id").eq("property_id", resourceId)
        .or(`agent_user_id.eq.${recipientId},landlord_user_id.eq.${recipientId}`)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (partyError) throw partyError;
      if (party) return { allowed: true, reason: "assignment_party" };
    }
    if (!roles.includes("agent")) return { allowed: false, reason: "property_recipient_mismatch" };

    let assignmentQuery = svc.from("property_agent_assignments")
      .select("id,scope,status,revoked_at,starts_at,expires_at")
      .eq("agent_user_id", recipientId).eq("property_id", resourceId);
    if (!isAssignmentEvent) {
      assignmentQuery = assignmentQuery.eq("status", "approved").is("revoked_at", null)
        .lte("starts_at", now).or(`expires_at.is.null,expires_at.gt.${now}`);
    }
    const { data: assignment, error: assignmentError } = await assignmentQuery.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (assignmentError) throw assignmentError;
    return assignment
      ? { allowed: true, reason: isAssignmentEvent ? "assignment_party" : "active_property_delegation" }
      : { allowed: false, reason: "agent_delegation_inactive" };
  }

  if (resourceType === "conversation") {
    const { data: conversation, error } = await svc.from("conversations")
      .select("student_id,landlord_id,agent_id,property_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!conversation) return { allowed: false, reason: "conversation_scope_missing" };
    if (conversation.student_id === recipientId || conversation.landlord_id === recipientId) {
      return { allowed: true, reason: "conversation_participant" };
    }
    if (conversation.agent_id !== recipientId || !roles.includes("agent")) {
      return { allowed: false, reason: "conversation_recipient_mismatch" };
    }
    const { data: assignment, error: assignmentError } = await svc.from("property_agent_assignments")
      .select("id").eq("agent_user_id", recipientId).eq("property_id", conversation.property_id)
      .eq("status", "approved").is("revoked_at", null).lte("starts_at", now)
      .or(`expires_at.is.null,expires_at.gt.${now}`).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment || !await hasAgentPermission(conversation.property_id, "agent.messaging.read")) {
      return { allowed: false, reason: "agent_messaging_permission_inactive" };
    }
    return { allowed: true, reason: "active_conversation_delegation" };
  }

  if (resourceType === "property_inspection" || resourceType === "property_team_task") {
    const table = resourceType === "property_inspection" ? "property_inspections" : "property_team_tasks";
    const { data: item, error } = await svc.from(table)
      .select("property_id,assigned_agent_profile_id,created_by_profile_id")
      .eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!item) return { allowed: false, reason: "delegated_work_item_missing" };
    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", item.property_id)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    if (owner) return { allowed: true, reason: "delegated_work_owner" };
    const isAssignedAgent = item.assigned_agent_profile_id === recipientId;
    const isCreator = item.created_by_profile_id === recipientId;
    if ((!isAssignedAgent && !isCreator) || !roles.includes("agent")) {
      return { allowed: false, reason: "delegated_work_recipient_mismatch" };
    }
    const { data: assignment, error: assignmentError } = await svc.from("property_agent_assignments")
      .select("id").eq("agent_user_id", recipientId).eq("property_id", item.property_id)
      .eq("status", "approved").is("revoked_at", null).lte("starts_at", now)
      .or(`expires_at.is.null,expires_at.gt.${now}`).maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment) return { allowed: false, reason: "agent_delegation_inactive" };
    const permission = resourceType === "property_inspection" ? "agent.inspections.read_assigned" : "agent.team.read_assigned";
    if (!await hasAgentPermission(item.property_id, permission)) return { allowed: false, reason: "agent_work_permission_inactive" };
    return { allowed: true, reason: "active_delegated_work_assignment" };
  }

  if (resourceType === "maintenance_request") {
    const { data: request, error } = await svc.from("maintenance_requests")
      .select("property_id,requester_profile_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!request) return { allowed: false, reason: "maintenance_request_missing" };
    if (request.requester_profile_id === recipientId) return { allowed: true, reason: "maintenance_requester" };
    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", request.property_id)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    if (owner) return { allowed: true, reason: "maintenance_property_owner" };
    if (!roles.includes("agent")) return { allowed: false, reason: "maintenance_recipient_mismatch" };
    let maintenanceAssignment = svc.from("maintenance_assignments")
      .select("id").eq("request_id", resourceId).eq("assigned_agent_profile_id", recipientId);
    if (!isAssignmentEvent) maintenanceAssignment = maintenanceAssignment.is("unassigned_at", null);
    const { data: assigned, error: maintenanceError } = await maintenanceAssignment.limit(1).maybeSingle();
    if (maintenanceError) throw maintenanceError;
    if (!assigned) return { allowed: false, reason: "maintenance_assignment_inactive" };
    if (eventType === "assignment.revoked") return { allowed: true, reason: "maintenance_assignment_revocation_notice" };
    const { data: delegation, error: delegationError } = await svc.from("property_agent_assignments")
      .select("id").eq("agent_user_id", recipientId).eq("property_id", request.property_id)
      .eq("status", "approved").is("revoked_at", null).lte("starts_at", now)
      .or(`expires_at.is.null,expires_at.gt.${now}`).maybeSingle();
    if (delegationError) throw delegationError;
    if (!delegation || !await hasAgentPermission(request.property_id, "agent.maintenance.read_assigned")) {
      return { allowed: false, reason: "agent_maintenance_permission_inactive" };
    }
    return { allowed: true, reason: "active_maintenance_delegation" };
  }

  if (resourceType === "tenant_complaint") {
    const { data: complaint, error } = await svc.from("tenant_complaints")
      .select("property_id,requester_profile_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!complaint) return { allowed: false, reason: "tenant_complaint_missing" };
    if (complaint.requester_profile_id === recipientId) return { allowed: true, reason: "complaint_requester" };
    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", complaint.property_id)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    if (owner) return { allowed: true, reason: "complaint_property_owner" };
    if (!roles.includes("agent")) return { allowed: false, reason: "complaint_recipient_mismatch" };
    const { data: delegation, error: delegationError } = await svc.from("property_agent_assignments")
      .select("id").eq("agent_user_id", recipientId).eq("property_id", complaint.property_id)
      .eq("status", "approved").is("revoked_at", null).lte("starts_at", now)
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .in("scope", ["property_manager", "full_authorized_manager"]).maybeSingle();
    if (delegationError) throw delegationError;
    if (!delegation || !await hasAgentPermission(complaint.property_id, "agent.tenants.complaints.manage_assigned")) {
      return { allowed: false, reason: "agent_complaint_permission_inactive" };
    }
    return { allowed: true, reason: "active_complaint_delegation" };
  }

  if (resourceType === "review") {
    const { data: review, error } = await svc.from("reviews")
      .select("student_id,property_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!review) return { allowed: false, reason: "review_scope_missing" };
    if (review.student_id === recipientId) return { allowed: true, reason: "review_student" };
    const { data: owner, error: ownerError } = await svc.from("property_ownerships")
      .select("property_id").eq("property_id", review.property_id)
      .eq("landlord_user_id", recipientId).maybeSingle();
    if (ownerError) throw ownerError;
    return owner
      ? { allowed: true, reason: "review_property_owner" }
      : { allowed: false, reason: "review_recipient_mismatch" };
  }

  if (resourceType === "refund") {
    const { data: refund, error } = await svc.from("refunds")
      .select("requested_by").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!refund) return { allowed: false, reason: "refund_scope_missing" };
    if (refund.requested_by !== recipientId && !isFinanceAdmin) {
      return { allowed: false, reason: "finance_role_inactive" };
    }
  }

  if (resourceType === "payout_request") {
    const { data: payout, error } = await svc.from("payout_requests")
      .select("request_user_id").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!payout) return { allowed: false, reason: "payout_scope_missing" };
    if (payout.request_user_id !== recipientId && !isFinanceAdmin) {
      return { allowed: false, reason: "finance_role_inactive" };
    }
  }

  if (resourceType === "support_ticket") {
    const { data: ticket, error } = await svc.from("support_tickets")
      .select("requester_id,assigned_to").eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!ticket) return { allowed: false, reason: "support_ticket_scope_missing" };
    if (ticket.requester_id !== recipientId) {
      const [readPermission, manageAllPermission] = await Promise.all([
        svc.rpc("has_permission", { p_user: recipientId, p_permission: "support.tickets.read" }),
        svc.rpc("has_permission", { p_user: recipientId, p_permission: "support.tickets.manage_all" }),
      ]);
      if (readPermission.error || manageAllPermission.error) throw readPermission.error ?? manageAllPermission.error;
      const canReadQueue = readPermission.data === true;
      const canManageAll = manageAllPermission.data === true;
      const assigned = ticket.assigned_to === recipientId && canReadQueue;
      const unassignedQueue = ticket.assigned_to === null && canReadQueue &&
        ["support.ticket.created", "support.ticket.responded", "support.ticket.reopened"].includes(eventType);
      const escalationSupervisor = eventType === "support.ticket.escalated" && canManageAll;
      if (!assigned && !unassignedQueue && !escalationSupervisor) {
        return { allowed: false, reason: "support_permission_or_assignment_inactive" };
      }
    }
  }

  if (resourceType === "verification_case") {
    const { data: verificationCase, error } = await svc.from("verification_cases")
      .select("entity_user_id,entity_property_id,entity_type")
      .eq("id", resourceId).maybeSingle();
    if (error) throw error;
    if (!verificationCase) return { allowed: false, reason: "verification_case_missing" };
    if (verificationCase.entity_user_id === recipientId) return { allowed: true, reason: "verification_applicant" };
    if (verificationCase.entity_type === "property" && verificationCase.entity_property_id) {
      const { data: owner, error: ownerError } = await svc.from("property_ownerships")
        .select("property_id").eq("property_id", verificationCase.entity_property_id)
        .eq("landlord_user_id", recipientId).maybeSingle();
      if (ownerError) throw ownerError;
      if (owner) return { allowed: true, reason: "verification_property_owner" };
    }
    if (!roles.includes("verification_officer")) return { allowed: false, reason: "reviewer_role_inactive" };
    if (eventType === "verification.case.reassigned") {
      return { allowed: true, reason: "active_reviewer_reassignment_notice" };
    }
    const { data: assignment, error: assignmentError } = await svc.from("verification_case_assignments")
      .select("verification_case_id").eq("verification_case_id", resourceId)
      .eq("reviewer_id", recipientId).maybeSingle();
    if (assignmentError) throw assignmentError;
    return assignment
      ? { allowed: true, reason: "current_verification_reviewer" }
      : { allowed: false, reason: "verification_case_not_assigned" };
  }

  // Unknown resource types must fail closed. Adding a new outbox resource
  // requires an explicit ownership/role check above and a regression test.
  return { allowed: false, reason: "unsupported_notification_resource_type" };
}

function effectiveCategory(eventType: string, supplied: unknown): string {
  if (typeof supplied === "string" && supplied.length) return supplied;
  // These lifecycle events carry an explicit category from their database
  // trigger. Without one, default them to non-critical rather than SMS.
  if (eventType === "payout_update" || eventType === "verification_update") return "action_required";
  if (SMS_EVENTS.has(eventType) || /security|refund\.processed|payout\.processed/.test(eventType)) return "critical";
  if (/\.assigned|\.escalated|\.rejected|\.approved|payment|booking/.test(eventType)) return "action_required";
  return "informational";
}

function asObject(value: unknown): Payload { return value && typeof value === "object" && !Array.isArray(value) ? value as Payload : {}; }
function stringValue(value: unknown, fallback: string): string { return typeof value === "string" && value.length ? value : fallback; }
function safeHref(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) return null;
  return value.slice(0, 500);
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}
function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "unknown_error";
  return message.replace(/(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g, "[redacted]")
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]").slice(0, 300);
}
