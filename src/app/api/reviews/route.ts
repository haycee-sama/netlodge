import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { submitReview } from "@/lib/supabase/review-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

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

  // ─── Notification: review submitted ───
  try {
    const { notify } = await import("@/lib/notifications/notify");
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient();
    const { data: booking } = await admin.from("bookings")
      .select("rentable_units(properties(landlord_id, name))")
      .eq("id", body.bookingId).single();
    const landlordId = (booking?.rentable_units as any)?.properties?.landlord_id;
    if (landlordId) notify({
      recipientIds: [landlordId], type: "review_update",
      title: "New review received", body: `A student left a ${body.overallRating}-star review: "${body.title}"`,
      href: `/landlord/properties`, category: "informational",
      entityType: "review", entityId: body.bookingId });
  } catch { /* Non-fatal */ }

  return NextResponse.json({ success: true }, { status: 201 });
}
