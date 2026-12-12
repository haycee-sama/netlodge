import { authenticateWorkerRequest } from "@/lib/api/worker-auth";
import { runNotificationWorker } from "@/lib/notifications/worker";
import { serviceClient } from "@/lib/api/service-client";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!authenticateWorkerRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const size = Number(process.env.WORKER_BATCH_SIZE ?? 20);
    const result = await runNotificationWorker(Number.isFinite(size) ? size : 20);
    return NextResponse.json({ status: "processed", ...result });
  } catch {
    return NextResponse.json({ error: "Notification worker failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  if (!authenticateWorkerRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const svc = serviceClient() as any;
    const [pending, processing, failed, sent, skipped] = await Promise.all([
      svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("status", "pending"),
      svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("status", "processing"),
      svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("status", "failed"),
      svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("status", "sent"),
      svc.from("notification_delivery_logs").select("id", { count: "exact", head: true }).eq("status", "skipped"),
    ]);
    if ([pending, processing, failed, sent, skipped].some((x) => x.error)) {
      return NextResponse.json({ error: "Could not read delivery health" }, { status: 500 });
    }
    return NextResponse.json({
      delivery: { pending: pending.count ?? 0, processing: processing.count ?? 0, failed: failed.count ?? 0, sent: sent.count ?? 0, skipped: skipped.count ?? 0 },
      providers: {
        resend: { configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL) },
        termii: { configured: Boolean(process.env.TERMII_API_KEY && process.env.TERMII_SENDER_ID) },
      },
    });
  } catch {
    return NextResponse.json({ error: "Could not read delivery health" }, { status: 500 });
  }
}
