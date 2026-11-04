import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { sendCriticalSmsToUser } from "@/lib/notifications/sms";
import type { SmsCategory } from "@/lib/notifications/sms-categories";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/notifications/sms/send
 *
 * Send an SMS to a user. Admin only (super_admin or support_staff).
 * Used for manual critical alerts (e.g., outage notification).
 *
 * Body: { userId: string, message: string, category: SmsCategory }
 *
 * NOTE: SMS is NEVER used for marketing. This endpoint enforces that
 * by accepting only valid critical categories.
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "sms-send", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;

  let body: { userId?: string; message?: string; category?: SmsCategory };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.userId) return NextResponse.json({ error: "userId is required" }, { status: 400 });
  if (!body.message || body.message.trim().length === 0) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }
  if (body.message.length > 918) {
    return NextResponse.json({ error: "message too long (max 918 chars)" }, { status: 400 });
  }

  const validCategories: SmsCategory[] = [
    "booking_confirmation", "payment_failure", "booking_cancellation",
    "verification_decision", "payout_settlement", "dispute_update",
    "account_deletion_warning", "critical_alert",
  ];
  if (!body.category || !validCategories.includes(body.category)) {
    return NextResponse.json(
      { error: `category must be one of: ${validCategories.join(", ")}` },
      { status: 400 },
    );
  }

  const result = await sendCriticalSmsToUser(body.userId, body.message.trim(), body.category);

  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true, logId: result.logId, messageId: result.messageId });
}
