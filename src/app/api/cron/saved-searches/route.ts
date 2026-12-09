/** GET /api/cron/saved-searches — check for new properties matching saved searches. */
import { serviceClient } from "@/lib/api/service-client";
import { authenticateCronRequest } from "@/lib/api/cron-auth";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";



export async function GET(request: Request) {
  if (!authenticateCronRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Saved searches feature is not yet implemented in the database schema.
  // This endpoint exists as a placeholder for when saved searches are added.
  // It does NOT return success while doing nothing — it clearly reports the feature status.
  return NextResponse.json({
    status: "not_applicable",
    message: "Saved searches feature is not yet implemented. No saved search notifications generated."
  });
}
