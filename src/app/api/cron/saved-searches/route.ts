/** GET /api/cron/saved-searches — check for new properties matching saved searches. */
import { serviceClient } from "@/lib/api/service-client";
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
  // Saved searches feature is not yet implemented in the database schema.
  // This endpoint exists as a placeholder for when saved searches are added.
  // It does NOT return success while doing nothing — it clearly reports the feature status.
  return NextResponse.json({
    status: "not_applicable",
    message: "Saved searches feature is not yet implemented. No saved search notifications generated."
  });
}
