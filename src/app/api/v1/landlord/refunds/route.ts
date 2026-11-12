/**
 * GET /api/v1/landlord/refunds — list cancellations (which trigger refunds)
 * for bookings on the landlord's properties.
 *
 * Returns booking_cancellations joined with the booking reference, property
 * name, and the refund amount (caution fee that would be refunded).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.finance.read_own");
    const rl = await enforceRateLimit(`${profileId}:landlord:refunds:list`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();

    // Get owned property IDs
    const { data: ownerships } = await supabase
      .from("property_ownerships")
      .select("property_id")
      .eq("landlord_user_id", profileId);
    const propIds = (ownerships ?? []).map(o => o.property_id);
    if (propIds.length === 0) return ok([]);

    // Get cancelled bookings on those properties
    const { data, error } = await supabase
      .from("booking_cancellations")
      .select(`
        id, reason, cancelled_at, cancelled_by,
        bookings!inner (
          id, reference, status, property_id,
          properties!inner ( name ),
          booking_cost_breakdowns ( caution_fee_kobo, total_kobo )
        )
      `)
      .in("bookings.property_id", propIds)
      .order("cancelled_at", { ascending: false })
      .limit(50);

    if (error) return fail("internal_error", "Lookup failed");

    const refunds = (data ?? []).map(r => {
      const booking = Array.isArray(r.bookings) ? r.bookings[0] : r.bookings;
      const cost = booking?.booking_cost_breakdowns?.[0];
      return {
        cancellation_id: r.id,
        reason: r.reason,
        cancelled_at: r.cancelled_at,
        cancelled_by: r.cancelled_by,
        booking_id: booking?.id,
        booking_reference: booking?.reference,
        booking_status: booking?.status,
        property_name: booking?.properties?.name ?? "Unknown",
        caution_fee_kobo: cost?.caution_fee_kobo ?? 0,
        total_kobo: cost?.total_kobo ?? 0,
      };
    });

    return ok(refunds);
  });
}
