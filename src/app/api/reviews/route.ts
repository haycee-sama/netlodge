import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { submitReview } from "@/lib/supabase/review-service";

/** POST /api/reviews — submit a review for a completed/active booking */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "review-submit", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  let body: { bookingId?: string; overallRating?: number; cleanlinessRating?: number; locationRating?: number; valueRating?: number; title?: string; body?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.bookingId) return NextResponse.json({ error: "bookingId required" }, { status: 400 });
  if (!body.overallRating || body.overallRating < 1 || body.overallRating > 5) return NextResponse.json({ error: "overallRating must be 1-5" }, { status: 400 });
  if (!body.title || body.title.trim().length < 3) return NextResponse.json({ error: "title required (min 3 chars)" }, { status: 400 });

  const result = await submitReview({
    bookingId: body.bookingId,
    overallRating: body.overallRating,
    cleanlinessRating: body.cleanlinessRating,
    locationRating: body.locationRating,
    valueRating: body.valueRating,
    title: body.title,
    body: body.body,
  });

  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true }, { status: 201 });
}
