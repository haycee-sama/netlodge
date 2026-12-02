/** GET /api/cron/config-activate — auto-activate scheduled config changes. */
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
  // API-3 Workstream A2: one correlation id per cron invocation, bound into
  // every structured log line and echoed in the response.
  const logger = createJobLogger("cron/config-activate", request.headers.get(CORRELATION_ID_HEADER));
  const startedAt = Date.now();
  const svc = serviceClient();
  // Find approved versions whose effective_from has arrived
  const { data: due } = await svc
    .from("platform_config_versions")
    .select("id")
    .eq("status", "approved")
    .lte("effective_from", new Date().toISOString());

  let activated = 0;
  for (const v of due ?? []) {
    const { error } = await svc.rpc("activate_scheduled_config", { p_version_id: v.id });
    if (error) {
      logger.warn("config-activate.version_failed", { versionId: v.id, err: error });
    } else {
      activated++;
    }
  }
  logger.info("config-activate.completed", {
    outcome: "completed",
    checked: due?.length ?? 0,
    activated,
    durationMs: Date.now() - startedAt,
  });
  return NextResponse.json(
    { activated, checked: due?.length ?? 0, correlationId: logger.correlationId },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
