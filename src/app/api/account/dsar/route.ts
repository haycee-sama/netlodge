import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { submitDsar, fetchUserDsarRequests, type DsarRequestType } from "@/lib/supabase/ndpa-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/account/dsar
 * Returns the current user's DSAR request history.
 *
 * POST /api/account/dsar
 * Body: { requestType: DsarRequestType, description: string }
 * Submits a new DSAR request. Erasure requests are redirected to the
 * account deletion flow (the RPC rejects them with a clear message).
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "dsar-read", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const items = await fetchUserDsarRequests(request);
  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "dsar-submit", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  let body: { requestType?: DsarRequestType; description?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const validTypes: DsarRequestType[] = ["access", "export", "rectification", "erasure", "objection"];
  if (!body.requestType || !validTypes.includes(body.requestType)) {
    return NextResponse.json(
      { error: `requestType must be one of: ${validTypes.join(", ")}` },
      { status: 400 },
    );
  }

  if (!body.description || body.description.trim().length < 10) {
    return NextResponse.json({ error: "description must be at least 10 characters" }, { status: 400 });
  }

  const result = await submitDsar(body.requestType, body.description, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ success: true, dsarId: result.dsarId }, { status: 201 });
}
