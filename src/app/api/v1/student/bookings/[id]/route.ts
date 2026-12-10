/**
 * GET /api/v1/student/bookings/[id] — fetch a booking belonging to the
 * authenticated student.
 * ===========================================================================
 * RLS: bookings_select_own_or_manager — a student sees only their own rows.
 * A booking belonging to another student returns 404 (concealed — no leak).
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

    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:bookings:detail`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    // RLS ensures only the student's own bookings are visible.
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, updated_at, cancelled_at, cancelled_by,
        cancellation_reason, notes, student_id,
        properties!inner ( id, name, slug, address, city, state ),
        booking_items ( id, unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version ),
        booking_status_history ( previous_status, new_status, changed_by, changed_at, reason, source ),
        booking_cancellations ( cancelled_by, reason, cancelled_at ),
        booking_checkins ( checked_in_by, checked_in_at ),
        booking_checkouts ( checked_out_by, checked_out_at )
      `)
      .eq("id", parsed.data)
      .maybeSingle();

    if (error) {
      // Retry with LEFT join in case the booking references a missing
      // property — better to return the booking without property info
      // than a hard "Lookup failed".
      const { data: fb, error: fbErr } = await supabase
        .from("bookings")
        .select(`
          id, reference, status, check_in_date, check_out_date, rental_period,
          hold_expires_at, created_at, updated_at, cancelled_at, cancelled_by,
          cancellation_reason, notes,
          properties ( id, name, slug, address ),
          booking_items ( id, unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
          booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, rental_period, service_fee_rate_pct, finding_fee_rate_pct, referrer_user_id, fee_rule_version ),
          booking_status_history ( previous_status, new_status, changed_by, changed_at, reason, source ),
          booking_cancellations ( cancelled_by, reason, cancelled_at ),
          booking_checkins ( checked_in_by, checked_in_at ),
          booking_checkouts ( checked_out_by, checked_out_at )
        `)
        .eq("id", parsed.data)
        .maybeSingle();
      if (fbErr) {
        console.error("[student/bookings/detail] fallback query failed", { code: fbErr.code, message: fbErr.message });
        return fail("internal_error", "Could not load booking details. Please try again.");
      }
      if (!fb) return fail("not_found", "Resource not available");

      // Preserve the normal detail response shape even when the property join
      // must fall back to a LEFT join.
      const fallback = fb as any;
      return ok({
        id: fallback.id,
        reference: fallback.reference,
        status: fallback.status,
        check_in_date: fallback.check_in_date,
        check_out_date: fallback.check_out_date,
        rental_period: fallback.rental_period,
        hold_expires_at: fallback.hold_expires_at,
        created_at: fallback.created_at,
        updated_at: fallback.updated_at,
        cancelled_at: fallback.cancelled_at,
        cancelled_by: fallback.cancelled_by,
        cancellation_reason: fallback.cancellation_reason,
        notes: fallback.notes,
        student_id: profileId,
        property: fallback.properties ? {
          id: fallback.properties.id,
          name: fallback.properties.name,
          slug: fallback.properties.slug,
          address: fallback.properties.address,
          city: null,
          state: null,
        } : null,
        unit: fallback.booking_items?.[0] ?? null,
        cost: fallback.booking_cost_breakdowns?.[0] ?? null,
        status_history: fallback.booking_status_history ?? [],
        cancellation: fallback.booking_cancellations?.[0] ?? null,
        checkin: fallback.booking_checkins?.[0] ?? null,
        checkout: fallback.booking_checkouts?.[0] ?? null,
      });
    }
    if (!data) return fail("not_found", "Resource not available");

    // Reshape nested PostgREST joins into the flat { property, unit, cost }
    // shape the booking detail page expects — mirrors the list endpoint's
    // mapper so the same UI works on both pages.
    const b = data as any;
    const reshaped = {
      id: b.id,
      reference: b.reference,
      status: b.status,
      check_in_date: b.check_in_date,
      check_out_date: b.check_out_date,
      rental_period: b.rental_period,
      hold_expires_at: b.hold_expires_at,
      created_at: b.created_at,
      updated_at: b.updated_at,
      cancelled_at: b.cancelled_at,
      cancelled_by: b.cancelled_by,
      cancellation_reason: b.cancellation_reason,
      notes: b.notes,
      student_id: b.student_id,
      property: b.properties
        ? {
            id: b.properties.id,
            name: b.properties.name,
            slug: b.properties.slug,
            address: b.properties.address,
            city: b.properties.city,
            state: b.properties.state,
          }
        : null,
      unit: b.booking_items?.[0] ?? null,
      cost: b.booking_cost_breakdowns?.[0] ?? null,
      status_history: b.booking_status_history ?? [],
      cancellation: b.booking_cancellations?.[0] ?? null,
      checkin: b.booking_checkins?.[0] ?? null,
      checkout: b.booking_checkouts?.[0] ?? null,
    };

    return ok(reshaped);
  });
}
