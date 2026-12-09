/**
 * GET /api/v1/agent/bookings/[id] — read-only booking detail for an agent
 * with an active assignment to the booking's property.
 * ===========================================================================
 * Phase 6 §9. RLS filters to bookings on assigned properties only. If the
 * agent's assignment has expired or been revoked, RLS hides the booking
 * (returns 404 — concealed, no leak).
 *
 * This GET route is read-only. Separate check-in/check-out POST endpoints are
 * available only when agent.bookings.coordinate_assigned is delegated for
 * this booking's property. Agents cannot cancel or financially modify bookings.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");

    const { profileId } = await requirePermission("agent.bookings.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:bookings:detail`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    // Resolve only the property scope first; booking detail is returned only
    // when the owner delegated the booking-coordination capability.
    const { data: bookingScope, error: scopeError } = await supabase
      .from("bookings")
      .select("property_id")
      .eq("id", parsed.data)
      .maybeSingle();
    if (scopeError) return fail("internal_error", "Lookup failed");
    if (!bookingScope) return fail("not_found", "Resource not available");

    const { data: canCoordinate, error: permissionError } = await supabase.rpc("has_agent_assignment_permission", {
      p_user: profileId,
      p_property_id: bookingScope.property_id,
      p_permission_code: "agent.bookings.coordinate_assigned",
    });
    if (permissionError) return fail("internal_error", "Could not verify booking permission");
    if (!canCoordinate) return fail("not_found", "Resource not available");

    const { data, error } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, updated_at, cancelled_at,
        properties!inner ( id, name, slug, address ),
        booking_items ( id, unit_id, unit_name_snapshot, unit_type_snapshot ),
        booking_status_history ( previous_status, new_status, changed_at )
      `)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error) return fail("internal_error", "Lookup failed");
    if (!data) return fail("not_found", "Resource not available");

    // Agent responses omit tenant identity, check-in/out history, and all
    // price/fee/referral breakdowns. Agents receive only the minimum booking status history needed for operations.
    return ok(data);
  });
}
