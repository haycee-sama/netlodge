import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";
import {
  requestBookingModification,
  fetchBookingModifications,
} from "@/lib/supabase/booking-modification-service";

/**
 * GET /api/booking-modifications?bookingId=...
 * Returns modification requests for a booking.
 *
 * POST /api/booking-modifications
 * Body: { bookingId, requestedCheckIn, requestedCheckOut, reason }
 * Requests a date change. Only allowed > 7 days before check-in.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "mod-read", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const bookingId = request.nextUrl.searchParams.get("bookingId");
  if (!bookingId) {
    return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
  }

  const items = await fetchBookingModifications(bookingId);
  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "mod-request", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  let body: { bookingId?: string; requestedCheckIn?: string; requestedCheckOut?: string; reason?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.bookingId) return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
  if (!body.requestedCheckIn) return NextResponse.json({ error: "requestedCheckIn is required" }, { status: 400 });
  if (!body.requestedCheckOut) return NextResponse.json({ error: "requestedCheckOut is required" }, { status: 400 });
  if (!body.reason || body.reason.trim().length < 10) {
    return NextResponse.json({ error: "reason must be at least 10 characters" }, { status: 400 });
  }

  const result = await requestBookingModification(
    body.bookingId,
    body.requestedCheckIn,
    body.requestedCheckOut,
    body.reason,
  );

  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true, modificationId: result.modificationId }, { status: 201 });
}
