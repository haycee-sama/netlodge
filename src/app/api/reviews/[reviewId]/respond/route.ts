import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { respondToReview } from "@/lib/supabase/review-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/** POST /api/reviews/[reviewId]/respond — landlord responds to a review */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reviewId: string }> }) {
  const sec = await securityCheck(request, "review-respond", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  const { reviewId } = await params;
  if (!reviewId) return NextResponse.json({ error: "reviewId required" }, { status: 400 });

  let body: { response?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.response || body.response.trim().length < 10) {
    return NextResponse.json({ error: "response required (min 10 chars)" }, { status: 400 });
  }

  const result = await respondToReview(reviewId, body.response);
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true });
}
