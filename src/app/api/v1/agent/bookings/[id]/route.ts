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
    // RLS hides bookings whose property the agent is not actively assigned to.
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, updated_at, cancelled_at,
        properties!inner ( id, name, slug, address ),
        booking_items ( id, unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, referrer_user_id, fee_rule_version ),
        booking_status_history ( previous_status, new_status, changed_at, reason, source )
      `)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error) return fail("internal_error", "Lookup failed");
    if (!data) return fail("not_found", "Resource not available");

    // NOTE: the agent response OMITS student_id, cancellations, checkins,
    // and checkouts — agents do not need tenant identity or occupancy
    // modification history for their read-only role.
    return ok(data);
  });
}
