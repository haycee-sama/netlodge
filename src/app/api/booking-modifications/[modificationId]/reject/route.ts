import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { rejectBookingModification } from "@/lib/supabase/booking-modification-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/booking-modifications/[modificationId]/reject
 * Landlord rejects a booking modification request with notes.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ modificationId: string }> },
) {
  const sec = await securityCheck(request, "mod-reject", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const { modificationId } = await params;
  if (!modificationId) return NextResponse.json({ error: "modificationId is required" }, { status: 400 });

  let body: { notes?: string };
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.notes || !body.notes.trim()) {
    return NextResponse.json({ error: "notes are required" }, { status: 400 });
  }

  const result = await rejectBookingModification(modificationId, body.notes);
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true });
}
