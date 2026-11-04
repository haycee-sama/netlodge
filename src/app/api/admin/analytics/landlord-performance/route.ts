import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { getLandlordPerformance } from "@/lib/analytics/events";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/analytics/landlord-performance?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Returns landlord performance benchmarking data for the given date range.
 * super_admin or finance_admin only.
 *
 * Metrics per landlord:
 *   - property_count, total_bookings, confirmed/cancelled/completed
 *   - acceptance_rate (%), dispute_count, dispute_rate (%)
 *   - total_revenue_kobo, avg_rating
 *
 * Sorted by total revenue descending.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "analytics-landlords", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const to = sp.get("to") ?? new Date().toISOString().slice(0, 10);
  const from = sp.get("from") ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const data = await getLandlordPerformance(from, to);
  return NextResponse.json(data);
}
