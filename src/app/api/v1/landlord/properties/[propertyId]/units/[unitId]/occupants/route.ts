/**
 * GET /api/v1/landlord/properties/[propertyId]/units/[unitId]/occupants
 *
 * Returns the current occupant(s) of a unit — bookings where status is
 * 'checked_in' or 'occupied'.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId, unitId } = await params;
    const { profileId } = await requirePropertyManagement(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit:occupants`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();

    // API-1C Batch 2 (NEEDS_AUTHZ fix): bind unitId to the propertyId already
    // verified by requirePropertyManagement. Without this, a landlord could
    // pass their own propertyId (passing the management check) and another
    // landlord's unitId, leaking that unit's booking_ids. The typed-client
    // units query is RLS-scoped (units visibility inherits property ownership),
    // so a cross-tenant unitId returns no row → 404.
    const { data: unitRow } = await supabase
      .from("units")
      .select("id, property_id")
      .eq("id", unitId)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (!unitRow) return fail("not_found", "Unit not available");

    // Find bookings for this unit that are currently active — use the typed
    // client for RLS scoping, but only select columns that exist on the
    // bookings table (no profiles join since the FK isn't in the type defs).
    const { data: bookings, error } = await supabase
      .from("bookings")
      .select("id, reference, status, check_in_date, check_out_date, student_id")
      .in("status", ["checked_in", "occupied"])
      .order("check_in_date", { ascending: false });

    if (error) return fail("internal_error", "Lookup failed");

    // Filter to bookings for this specific unit via booking_items. RLS on
    // booking_items inherits parent booking visibility, so the typed client
    // scopes correctly to the landlord's managed properties.
    const { data: items } = await supabase
      .from("booking_items")
      .select("booking_id")
      .eq("unit_id", unitId);

    const unitBookingIds = new Set((items ?? []).map(i => i.booking_id));
    const activeBookings = (bookings ?? []).filter(b => unitBookingIds.has(b.id));

    if (activeBookings.length === 0) return ok([]);

    // Fetch student profiles + check-in records for these bookings. The
    // student profiles read is intentionally cross-tenant (the managing
    // landlord legitimately needs occupant contact info) and `profiles` RLS is
    // self-scoped by design, so serviceClient is required here. booking_checkins
    // is RLS-scoped via parent booking visibility and could use the typed
    // client, but is kept on the service client for the single Promise.all
    // (both reads are post-ownership-check and touch only this unit's bookings).
    const studentIds = activeBookings.map(b => b.student_id);
    const bookingIds = activeBookings.map(b => b.id);

    const svc = serviceClient();
    const [studentsRes, checkinsRes] = await Promise.all([
      svc.from("profiles").select("id, first_name, last_name, email, phone").in("id", studentIds),
      svc.from("booking_checkins").select("booking_id, checked_in_at").in("booking_id", bookingIds),
    ]);

    const studentMap = new Map((studentsRes.data ?? []).map(s => [s.id, s]));
    const checkinMap = new Map((checkinsRes.data ?? []).map(c => [c.booking_id, c.checked_in_at]));

    const occupants = activeBookings.map(b => {
      const student = studentMap.get(b.student_id);
      const checkinAt = checkinMap.get(b.id);
      return {
        booking_id: b.id,
        reference: b.reference,
        status: b.status,
        check_in_date: b.check_in_date,
        check_out_date: b.check_out_date,
        student_name: [student?.first_name, student?.last_name].filter(Boolean).join(" ") || "Unknown",
        student_email: student?.email ?? null,
        student_phone: student?.phone ?? null,
        checked_in_at: checkinAt ?? null,
      };
    });

    return ok(occupants);
  });
}
