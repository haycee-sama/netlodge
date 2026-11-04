import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/bookings/[bookingId]/move-in-out — returns move-in/out records
 * POST /api/bookings/[bookingId]/move-in-out — record a move-in or move-out
 *   Body: { type: 'move_in' | 'move_out', photos: [path1, path2, path3], notes?: string }
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> },
) {
  const sec = await securityCheck(request, "move-in-out-read", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const { bookingId } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("move_in_out_records")
    .select("*")
    .eq("booking_id", bookingId)
    .order("recorded_at", { ascending: true });

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> },
) {
  const sec = await securityCheck(request, "move-in-out-record", { capacity: 5, refillPerSecond: 0.5 });
  if (sec) return sec;

  const { bookingId } = await params;
  if (!bookingId) return NextResponse.json({ error: "bookingId required" }, { status: 400 });

  let body: { type?: string; photos?: string[]; notes?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.type || !["move_in", "move_out"].includes(body.type)) {
    return NextResponse.json({ error: "type must be 'move_in' or 'move_out'" }, { status: 400 });
  }
  if (!body.photos || body.photos.length < 1 || body.photos.length > 3) {
    return NextResponse.json({ error: "1-3 photo paths required" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify caller is a booking participant
  const { data: booking, error: bookingError } = await supabase
    .from("bookings")
    .select("id, student_id, status")
    .eq("id", bookingId)
    .single();

  if (bookingError || !booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  // Check if caller is student or landlord of the property
  const isStudent = booking.student_id === user.id;
  let isLandlord = false;
  if (!isStudent) {
    const { data: prop } = await supabase
      .from("bookings")
      .select("rentable_units!inner ( properties!inner ( landlord_id ) )")
      .eq("id", bookingId)
      .single();
    isLandlord = (prop as any)?.rentable_units?.properties?.landlord_id === user.id;
  }

  if (!isStudent && !isLandlord) {
    return NextResponse.json({ error: "Not authorized: must be a booking participant" }, { status: 403 });
  }

  // Check for existing record of this type (idempotent)
  const { data: existing } = await supabase
    .from("move_in_out_records")
    .select("id")
    .eq("booking_id", bookingId)
    .eq("type", body.type)
    .limit(1);

  if (existing && existing.length > 0) {
    return NextResponse.json({ error: `${body.type === "move_in" ? "Move-in" : "Move-out"} already recorded for this booking` }, { status: 409 });
  }

  const { data: record, error } = await supabase
    .from("move_in_out_records")
    .insert({
      booking_id: bookingId,
      user_id: user.id,
      type: body.type,
      photo_1_path: body.photos[0] ?? null,
      photo_2_path: body.photos[1] ?? null,
      photo_3_path: body.photos[2] ?? null,
      notes: body.notes?.trim() || null,
    })
    .select("id")
    .single();

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 400 });
  return NextResponse.json({ success: true, id: record.id }, { status: 201 });
}
