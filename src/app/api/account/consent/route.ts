import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";
import {
  grantConsent,
  withdrawConsent,
  fetchUserConsents,
  type ConsentType,
} from "@/lib/supabase/ndpa-service";

/**
 * GET /api/account/consent
 * Returns the current user's consent history.
 *
 * POST /api/account/consent
 * Body: { action: 'grant' | 'withdraw', consentType: ConsentType, reason?: string }
 * Grants or withdraws a consent.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "consent-read", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const consents = await fetchUserConsents(request);
  return NextResponse.json({ items: consents });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "consent-mutate", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  let body: { action?: string; consentType?: ConsentType; reason?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.action || !["grant", "withdraw"].includes(body.action)) {
    return NextResponse.json({ error: "action must be 'grant' or 'withdraw'" }, { status: 400 });
  }

  const validTypes: ConsentType[] = ["data_processing", "marketing", "analytics", "third_party_sharing"];
  if (!body.consentType || !validTypes.includes(body.consentType)) {
    return NextResponse.json(
      { error: `consentType must be one of: ${validTypes.join(", ")}` },
      { status: 400 },
    );
  }

  const result = body.action === "grant"
    ? await grantConsent(body.consentType, request)
    : await withdrawConsent(body.consentType, body.reason, request);

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
