/**
 * GET /api/v1/landlord/properties/[propertyId]/units/[unitId]/occupants
 *
 * Returns the current occupant(s) of a unit — bookings where status is
 * 'checked_in' or 'occupied'.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ propertyId: string; unitId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId: rawPropertyId, unitId: rawUnitId } = await params;
    const propertyParsed = uuidSchema.safeParse(rawPropertyId);
    const unitParsed = uuidSchema.safeParse(rawUnitId);
    if (!propertyParsed.success || !unitParsed.success) {
      return fail("invalid_uuid", "Invalid property or unit id");
    }
    const propertyId = propertyParsed.data;
    const unitId = unitParsed.data;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:unit:occupants`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();

    // Verify the nested unit belongs to the property in the route before
    // using the service client for related booking-item/profile lookups.
    const { data: unit, error: unitError } = await supabase
      .from("units")
      .select("id")
      .eq("id", unitId)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (unitError) return fail("internal_error", "Could not verify unit");
    if (!unit) return fail("not_found", "Resource not available");

    // Keep the owner-scoped booking query constrained to this exact property.
    const { data: bookings, error } = await supabase
      .from("bookings")
      .select("id, reference, status, check_in_date, check_out_date, student_id")
      .eq("property_id", propertyId)
      .in("status", ["checked_in", "occupied"])
      .order("check_in_date", { ascending: false });

    if (error) return fail("internal_error", "Lookup failed");

    // Filter to bookings for this specific unit via booking_items
    const svc = serviceClient();
    const { data: items } = await svc
      .from("booking_items")
      .select("booking_id")
      .eq("unit_id", unitId);

    const unitBookingIds = new Set((items ?? []).map(i => i.booking_id));
    const activeBookings = (bookings ?? []).filter(b => unitBookingIds.has(b.id));

    if (activeBookings.length === 0) return ok([]);

    // Fetch student profiles + check-in records for these bookings
    const studentIds = activeBookings.map(b => b.student_id);
    const bookingIds = activeBookings.map(b => b.id);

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
