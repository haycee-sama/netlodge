/**
 * POST /api/v1/agent/bookings/[id]/check-out — property-scoped Agent booking operation.
 * Requires agent.bookings.coordinate_assigned on the booking's property.
 * The transactional RPC rechecks the same capability before changing status.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAgentBookingCoordination } from "@/lib/auth/agent-booking";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");

    const { profileId, supabase } = await requireAgentBookingCoordination(parsed.data);
    const rl = await enforceRateLimit(`${profileId}:agent:bookings:check-out`, "mutation");
    if (rl) return rl;

    const { data, error } = await supabase.rpc("landlord_check_out", {
      p_booking_id: parsed.data,
    });

    if (error) {
      const message = error.message || "";
      if (/not authenticated/i.test(message)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(message)) return fail("account_suspended", "Account not active");
      if (/not authorized for this booking|not your property/i.test(message)) {
        return fail("not_found", "Resource not available");
      }
      if (/booking not found/i.test(message)) return fail("not_found", "Booking not found");
      if (/cannot be checked out/i.test(message)) {
        return fail("conflict", `Booking cannot be checked out from its current status`);
      }
      console.error("Agent booking operation failed", { bookingId: parsed.data, operation: "check-out", code: error.code });
      return fail("internal_error", "Check-out failed");
    }

    return ok({ booking_id: data, checked_out: true });
  });
}
