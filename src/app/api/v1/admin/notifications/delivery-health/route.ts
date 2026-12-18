import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

/** Admin-only aggregate delivery telemetry. Recipient addresses and provider secrets are never returned. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.system.health.read");
    const limited = await enforceRateLimit(`${profileId}:admin:notification-delivery-health`, "read");
    if (limited) return limited;
    const svc = serviceClient() as any;
    const channels = ["in_app", "email", "sms", "web_push"];
    const statuses = ["pending", "processing", "sent", "failed", "skipped"];
    const counts = await Promise.all(channels.flatMap((channel) => statuses.map(async (status) => {
      const result = await svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("channel", channel).eq("status", status);
      return { channel, status, count: result.count ?? 0, error: Boolean(result.error) };
    })));
    const [recent, outbox] = await Promise.all([
      svc.from("notification_delivery_logs").select("id,outbox_event_id,channel,status,provider,attempts,next_retry_at,last_attempt_at,sent_at,failure_code,failure_message,created_at").in("status", ["failed", "skipped", "sent"]).order("updated_at", { ascending: false }).limit(100),
      svc.from("notification_outbox").select("id", { count: "exact", head: true }).in("status", ["pending", "processing", "failed"]),
    ]);
    if (counts.some((x) => x.error) || recent.error || outbox.error) return fail("internal_error", "Could not load notification delivery monitoring.");
    const summary = Object.fromEntries(channels.map((channel) => [channel, Object.fromEntries(statuses.map((status) => [status, counts.find((x) => x.channel === channel && x.status === status)?.count ?? 0]))]));
    return ok({
      channels: summary,
      outbox_open_events: outbox.count ?? 0,
      providers: {
        resend: { configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL), sender_configured: Boolean(process.env.RESEND_FROM_EMAIL) },
        termii: { configured: Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID), sender_configured: Boolean(process.env.TERMII_SENDER_ID), sender_id_valid: Boolean(process.env.TERMII_SENDER_ID && /^[A-Za-z0-9]{1,11}$/.test(process.env.TERMII_SENDER_ID)) },
      },
      recent: (recent.data ?? []).map((row: Record<string, unknown>) => ({ ...row, failure_message: typeof row.failure_message === "string" ? row.failure_message.slice(0, 200) : null })),
      checked_at: new Date().toISOString(),
    });
  });
}
