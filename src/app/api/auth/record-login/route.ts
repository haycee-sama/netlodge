import { NextRequest, NextResponse } from "next/server";
import { recordLoginEvent } from "@/lib/security/login-rules";

/**
 * POST /api/auth/record-login
 *
 * Records a login event after authentication (success or failure).
 * Called from the client-side signInWithEmail() after the Supabase Auth
 * call completes. The server extracts IP, user-agent, and approximate
 * geo from the request headers.
 *
 * Body: { email, userId?, success }
 * Returns: { success: true } (never errors — recording is best-effort)
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, userId, success } = body;

    if (!email || typeof email !== "string") {
      return NextResponse.json({ success: true }); // fail silently
    }

    const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const userAgent = request.headers.get("user-agent") ?? "unknown";

    // Record the login event (best-effort — never blocks)
    await recordLoginEvent({
      email: email.toLowerCase().trim(),
      userId: userId ?? undefined,
      ipAddress,
      userAgent,
      success: success === true,
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ success: true }); // never fail
  }
}
