import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { subscribeToPush, unsubscribeFromPush } from "@/lib/notifications/push";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/notifications/push/subscribe
 * Body: { endpoint, p256dhKey, authKey, userAgent? }
 * Subscribes the current user's device to push notifications.
 *
 * DELETE /api/notifications/push/subscribe?endpoint=...
 * Unsubscribes (deactivates the subscription).
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "push-subscribe", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  let body: { endpoint?: string; p256dhKey?: string; authKey?: string; userAgent?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.endpoint || !body.p256dhKey || !body.authKey) {
    return NextResponse.json(
      { error: "endpoint, p256dhKey, and authKey are required" },
      { status: 400 },
    );
  }

  const result = await subscribeToPush({
    endpoint: body.endpoint,
    p256dhKey: body.p256dhKey,
    authKey: body.authKey,
    userAgent: body.userAgent,
  });

  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true });
}

export async function DELETE(request: NextRequest) {
  const sec = await securityCheck(request, "push-unsubscribe", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const endpoint = request.nextUrl.searchParams.get("endpoint");
  if (!endpoint) {
    return NextResponse.json({ error: "endpoint is required" }, { status: 400 });
  }

  const result = await unsubscribeFromPush(endpoint);
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true });
}
