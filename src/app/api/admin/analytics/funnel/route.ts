import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { getFunnelData } from "@/lib/analytics/events";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/analytics/funnel?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Returns the booking conversion funnel for the given date range.
 * super_admin or finance_admin only (enforced by RLS on analytics_events).
 *
 * Funnel stages:
 *   search_performed → room_viewed → hold_placed → payment_initiated → booking_confirmed
 *
 * Response:
 *   { dateRange, stages: [{stage, count, conversionRate}], totalAtTop,
 *     totalAtBottom, overallConversionRate }
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "analytics-funnel", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const to = sp.get("to") ?? new Date().toISOString().slice(0, 10);
  const from = sp.get("from") ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const data = await getFunnelData(from, to);
  return NextResponse.json(data);
}
