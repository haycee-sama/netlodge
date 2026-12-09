import { AuthError } from "@/lib/auth/authorization";
import { requireAgentAssignmentPermission, requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

/**
 * Resolve a booking through Agent-visible RLS, then require the exact delegated
 * booking-coordination capability for the booking's property.
 */
export async function requireAgentBookingCoordination(bookingId: string) {
  const { profileId } = await requirePermission("agent.bookings.read_assigned");
  const supabase = await createTypedClient();

  const { data: booking, error } = await supabase
    .from("bookings")
    .select("id, property_id, status")
    .eq("id", bookingId)
    .maybeSingle();

  if (error) throw new AuthError(500, "Could not verify booking access");
  if (!booking) throw new AuthError(404, "Resource not available");

  await requireAgentAssignmentPermission(
    booking.property_id,
    "agent.bookings.coordinate_assigned",
  );

  return { profileId, supabase, booking };
}
