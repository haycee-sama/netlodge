import { NextRequest, NextResponse } from "next/server";
import { createDispute } from "@/lib/supabase/finance-service";
import { securityCheck } from "@/lib/security/api-security";

/**
 * POST /api/admin/finance/disputes/create
 *
 * File a new dispute. Available to students, landlords, super_admin, and
 * support_staff — the create_dispute RPC validates that the caller is a
 * participant in the booking (student_id or landlord_id of the booking).
 *
 * Body:
 *   { bookingId: string,
 *     subject: string,
 *     description: string,
 *     amountKobo?: number (optional; defaults to booking.outstanding_kobe) }
 *
 * Side effects (in the create_dispute RPC, atomic):
 *   - Dispute row created with status = 'open'
 *   - All payouts for the booking transition to 'on_hold' status
 *   - Audit log entry created
 *   - Initial dispute_transitions row created (action: 'filed')
 *
 * Email notifications (handled by notification service, post-RPC):
 *   - Email to counterparty (student or landlord)
 *   - Alert to finance_admin queue
 *
 * Related: NL-G-DISP-001 (File a dispute)
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "finance-dispute-create", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  let body: { bookingId?: string; subject?: string; description?: string; amountKobo?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.bookingId) {
    return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
  }
  if (!body.subject || !body.subject.trim()) {
    return NextResponse.json({ error: "subject is required" }, { status: 400 });
  }
  if (!body.description || !body.description.trim()) {
    return NextResponse.json({ error: "description is required" }, { status: 400 });
  }
  if (body.subject.length > 200) {
    return NextResponse.json({ error: "subject must be under 200 characters" }, { status: 400 });
  }
  if (body.description.length > 5000) {
    return NextResponse.json({ error: "description must be under 5000 characters" }, { status: 400 });
  }
  if (body.amountKobo !== undefined && (!Number.isInteger(body.amountKobo) || body.amountKobo < 0)) {
    return NextResponse.json({ error: "amountKobe must be a non-negative integer" }, { status: 400 });
  }

  const result = await createDispute(
    {
      bookingId: body.bookingId,
      subject: body.subject.trim(),
      description: body.description.trim(),
      amountKobo: body.amountKobo,
    },
    request,
  );

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(result.data, { status: 201 });
}
