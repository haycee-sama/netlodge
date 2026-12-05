/** GET /api/cron/saved-searches — check for new properties matching saved searches. */
import { serviceClient } from "@/lib/api/service-client";
import { createJobLogger } from "@/lib/api/job-logger";
import { CORRELATION_ID_HEADER } from "@/lib/api/correlation";
import { NextResponse } from "next/server";
import { authenticateCronRequest } from "@/lib/security/cron-auth";

export const dynamic = "force-dynamic";


export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const logger = createJobLogger("cron/saved-searches", request.headers.get(CORRELATION_ID_HEADER));
  // Saved searches feature is not yet implemented in the database schema.
  // This endpoint exists as a placeholder for when saved searches are added.
  // It does NOT return success while doing nothing — it clearly reports the feature status.
  logger.info("saved-searches.not_applicable", { outcome: "not_applicable" });
  return NextResponse.json(
    {
      status: "not_applicable",
      message: "Saved searches feature is not yet implemented. No saved search notifications generated.",
      correlationId: logger.correlationId,
    },
    { headers: { [CORRELATION_ID_HEADER]: logger.correlationId } },
  );
}
