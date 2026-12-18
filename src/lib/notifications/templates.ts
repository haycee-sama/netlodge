export type NotificationTemplate = { code: string; channel: string; subject: string | null; body_template: string; is_active: boolean };

const TEMPLATE_ALIASES: Record<string, string> = {
  "booking_cancellation": "booking.cancelled",
  "payment_success": "payment.confirmed",
  "payment_late_success": "payment.confirmed",
  "payment_failure": "payment.failed",
  "payment.success": "payment.confirmed",
  "message": "message.received",
  "verification.approved": "verification.approved",
  "verification.rejected": "verification.rejected",
};

export function templateCodeForEvent(eventType: string): string | null {
  if (["booking.created", "booking.cancelled", "payment.confirmed", "payment.failed", "verification.approved", "verification.rejected"].includes(eventType)) {
    return eventType;
  }
  return TEMPLATE_ALIASES[eventType] ?? null;
}

export function renderEmailBody(value: string): string {
  return value
    .replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char)
    .replace(/\r\n|\r|\n/g, "<br>");
}

export function renderNotificationTemplate(
  template: NotificationTemplate,
  values: Record<string, unknown>,
): { subject: string; body: string } {
  const interpolate = (source: string) => source
    .replace(/\\n/g, "\n")
    .replace(/\{\{\s*([a-zA-Z0-9_.-]{1,80})\s*\}\}/g, (_match, key: string) => {
      const value = key.split(".").reduce<unknown>((current, part) => {
        if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
        return (current as Record<string, unknown>)[part];
      }, values);
      return value === null || value === undefined ? "" : String(value).slice(0, 2000);
    });
  return {
    subject: interpolate(template.subject ?? "NetLodge update").replace(/[\r\n]/g, " ").slice(0, 200),
    body: interpolate(template.body_template).slice(0, 5000),
  };
}
