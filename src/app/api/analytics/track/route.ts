import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { trackEvent } from "@/lib/analytics/events";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/analytics/track
 *
 * Track an anonymous analytics event. Public (no auth required) —
 * used by the frontend to track funnel events like search_performed,
 * room_viewed, hold_placed, payment_initiated, booking_confirmed.
 *
 * Body: { eventName: string, sessionId?: string, properties?: object }
 *
 * Rate limited: 60 events per minute per IP (generous — analytics
 * events fire on user interaction).
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "analytics-track", { capacity: 60, refillPerSecond: 1 });
  if (sec) return sec;

  let body: { eventName?: string; sessionId?: string; properties?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.eventName || typeof body.eventName !== "string") {
    return NextResponse.json({ error: "eventName is required" }, { status: 400 });
  }

  if (body.eventName.length > 100) {
    return NextResponse.json({ error: "eventName must be under 100 characters" }, { status: 400 });
  }

  // Extract user ID from session if authenticated
  // (analytics_events.user_id is nullable — anon events are OK)
  const result = await trackEvent({
    eventName: body.eventName,
    sessionId: body.sessionId,
    properties: body.properties,
    userAgent: request.headers.get("user-agent") ?? undefined,
  });

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  return NextResponse.json({ success: true }, { status: 201 });
}
