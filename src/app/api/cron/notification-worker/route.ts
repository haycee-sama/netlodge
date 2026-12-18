import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { runNotificationWorker } from "@/lib/notifications/worker";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) {
    return NextResponse.json(
      { error: process.env.CRON_SECRET ? "Unauthorized" : "CRON_SECRET not configured" },
      { status: process.env.CRON_SECRET ? 401 : 503 },
    );
  }
  try {
    const size = Number(process.env.WORKER_BATCH_SIZE ?? 20);
    const result = await runNotificationWorker(Number.isFinite(size) ? size : 20);
    const hasTerminalFailures = result.event_failures > 0 || result.channels_failed > 0;
    return NextResponse.json(
      { status: hasTerminalFailures ? "processed_with_failures" : "processed", ...result },
      { status: hasTerminalFailures ? 503 : 200 },
    );
  } catch {
    return NextResponse.json({ error: "Notification worker failed" }, { status: 500 });
  }
}
