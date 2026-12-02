/** GET /api/cron/retention — daily data retention cleanup. */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function authenticate(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("x-vercel-cron-auth") || request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : header;
  if (!token || token.length !== expected.length) return false;
  return token === expected;
}

export async function GET(request: Request) {
  if (!authenticate(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const logger = createJobLogger("cron/retention", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc: any = serviceClient();
  const results: Record<string, number> = {};

  // 1. Expire stale holds (hold_expires_at < now, status = pending_payment)
  const { data: expiredHolds } = await svc
    .from("bookings").select("id").lt("hold_expires_at", new Date().toISOString())
    .in("status", ["pending_payment","payment_processing"]);
  if (expiredHolds && expiredHolds.length > 0) {
    await svc.from("bookings").update({ status: "expired" }).in("id", expiredHolds.map((b: any) => b.id));
  }
  results.expired_holds = expiredHolds?.length ?? 0;

  // 2. Clean up old delivered notification_outbox entries (older than 30 days)
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: oldOutbox } = await svc
    .from("notification_outbox").delete().eq("status","delivered").lt("delivered_at", cutoff).select("id");
  results.old_outbox_cleaned = oldOutbox?.length ?? 0;

  // 3. Clean up old read notifications (older than 90 days)
  const notifCutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { data: oldNotifs } = await svc
    .from("notifications").delete().not("read_at","is",null).lt("read_at", notifCutoff).select("id");
  results.old_notifications_cleaned = oldNotifs?.length ?? 0;

  logger.info("retention.completed", {
    outcome: "completed",
    ...results,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    { status: "completed", ...results, correlationId: logger.correlationId },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
