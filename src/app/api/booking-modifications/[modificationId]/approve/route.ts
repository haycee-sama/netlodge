import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { approveBookingModification } from "@/lib/supabase/booking-modification-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/booking-modifications/[modificationId]/approve
 * Landlord approves a booking modification request.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ modificationId: string }> },
) {
  const sec = await securityCheck(request, "mod-approve", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const { modificationId } = await params;
  if (!modificationId) return NextResponse.json({ error: "modificationId is required" }, { status: 400 });

  let body: { notes?: string } = {};
  try { body = await request.json(); } catch { /* optional */ }

  const result = await approveBookingModification(modificationId, body.notes);
  if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true });
}
