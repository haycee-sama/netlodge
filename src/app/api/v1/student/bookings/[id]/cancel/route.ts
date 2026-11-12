/**
 * POST /api/v1/student/bookings/[id]/cancel — cancel an eligible unpaid booking.
 * ===========================================================================
 * Phase 6 §7. Only bookings in 'pending_payment' or 'payment_processing'
 * status can be cancelled (Phase 6 does not process refunds for paid bookings).
 *
 * Body: { "reason": "<1..1000 chars>" }
 *
 * The actor is derived from the session. The cancel_booking RPC verifies
 * ownership + status inside the transactional boundary.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const cancelSchema = z.object({
  reason: z.string().min(1).max(1000),
}).strict();

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");

    const { profileId } = await requirePermission("student.bookings.cancel_own");
    const rl = await enforceRateLimit(`${profileId}:student:bookings:cancel`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsedBody = cancelSchema.safeParse(body);
    if (!parsedBody.success) {
      return fail("validation_failed", "Reason is required", { details: parsedBody.error.issues });
    }

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("cancel_booking", {
      p_booking_id: parsed.data,
      p_reason: parsedBody.data.reason,
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
      if (/booking not found/i.test(msg)) return fail("not_found", "Booking not found");
      if (/not your booking/i.test(msg)) return fail("not_found", "Resource not available");
      if (/cannot be cancelled/i.test(msg)) return fail("conflict", `Booking cannot be cancelled in current status`);
      if (/reason is required/i.test(msg)) return fail("validation_failed", "Reason is required");
      return fail("internal_error", "Cancellation failed");
    }

    return ok({ booking_id: data, cancelled: true });
  });
}
