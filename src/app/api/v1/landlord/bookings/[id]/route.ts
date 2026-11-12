/**
 * GET /api/v1/landlord/bookings/[id] — fetch a booking detail for a property
 * the landlord owns.
 * ===========================================================================
 * RLS: bookings_select_own_or_manager — landlord sees bookings for owned
 * properties only. A booking for another landlord's property returns 404
 * (concealed — no leak).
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

    const { profileId } = await requirePermission("landlord.bookings.read_managed");
    const rl = await enforceRateLimit(`${profileId}:landlord:bookings:detail`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, updated_at, cancelled_at, cancelled_by,
        cancellation_reason, notes, student_id,
        properties!inner ( id, name, slug, address ),
        booking_items ( id, unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version ),
        booking_status_history ( previous_status, new_status, changed_by, changed_at, reason, source ),
        booking_cancellations ( cancelled_by, reason, cancelled_at ),
        booking_checkins ( checked_in_by, checked_in_at ),
        booking_checkouts ( checked_out_by, checked_out_at )
      `)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error) return fail("internal_error", "Lookup failed");
    if (!data) return fail("not_found", "Resource not available");

    return ok(data);
  });
}
