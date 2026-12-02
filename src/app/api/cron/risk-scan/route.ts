/** GET /api/cron/risk-scan — auto-detect risk indicators (TD-16). */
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
  if (!authenticate(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const logger = createJobLogger("cron/risk-scan", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc = serviceClient();
  const { data, error } = await svc.rpc("scan_risk_indicators");
  if (error) {
    // API-3 A3: do NOT echo the raw DB error message in the HTTP response
    // (the previous `detail: error.message` could leak schema internals).
    // Log the full error server-side (safely serialized); return only a
    // stable code + the correlation id so an operator can find the log line.
    logger.error("risk-scan.scan_failed", { err: error });
    return NextResponse.json(
      { error: "Scan failed", correlationId: logger.correlationId },
      { status: 500, headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
    );
  }
  logger.info("risk-scan.completed", {
    outcome: "completed",
    flags_created: data ?? 0,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    { flags_created: data ?? 0, correlationId: logger.correlationId },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
