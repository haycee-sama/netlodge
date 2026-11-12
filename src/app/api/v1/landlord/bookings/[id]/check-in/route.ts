/**
 * POST /api/v1/landlord/bookings/[id]/check-in — landlord checks in a
 * confirmed booking.
 * ===========================================================================
 * Phase 6 §8. The landlord_check_in RPC verifies ownership + booking status
 * inside the transactional boundary.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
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

    const { profileId } = await requirePermission("landlord.bookings.checkin");
    const rl = await enforceRateLimit(`${profileId}:landlord:bookings:checkin`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("landlord_check_in", {
      p_booking_id: parsed.data,
    });

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/account not active/i.test(msg)) return fail("account_suspended", "Account not active");
      if (/missing permission/i.test(msg)) return fail("missing_permission", msg);
      if (/booking not found/i.test(msg)) return fail("not_found", "Booking not found");
      if (/not your property/i.test(msg)) return fail("not_found", "Resource not available");
      if (/cannot be checked in/i.test(msg)) return fail("conflict", `Booking cannot be checked in from current status`);
      return fail("internal_error", "Check-in failed");
    }

    return ok({ booking_id: data, checked_in: true });
  });
}
