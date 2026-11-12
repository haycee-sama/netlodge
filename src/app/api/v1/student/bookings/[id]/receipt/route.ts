/** GET /api/v1/student/bookings/[id]/receipt — download booking receipt as JSON. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:student:booking:receipt`, "read"); if (rl) return rl;
    
    // Verify booking belongs to student
    const svc: any = serviceClient();
    const { data: booking, error } = await svc
      .from("bookings")
      .select(`id, reference, status, check_in_date, check_out_date, rental_period, created_at,
        properties(name, slug, public_address_line, city, state),
        booking_cost_breakdowns(rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency, service_fee_rate_pct, finding_fee_rate_pct),
        payment_attempts(reference, status, amount_kobo, provider_verified_at)`)
      .eq("id", parsed.data)
      .eq("student_id", profileId)
      .maybeSingle();
    if (error || !booking) return fail("not_found", "Booking not available");
    // Only generate receipt for confirmed+ bookings
    if (!["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(booking.status)) {
      return fail("conflict", "Receipt only available for confirmed bookings");
    }
    return ok({
      receipt: {
        booking_reference: booking.reference,
        booking_status: booking.status,
        check_in: booking.check_in_date,
        check_out: booking.check_out_date,
        rental_period: booking.rental_period,
        created_at: booking.created_at,
        property: booking.properties,
        cost_breakdown: booking.booking_cost_breakdowns?.[0] ?? null,
        payment: booking.payment_attempts?.find((p: { status: string }) => p.status === "success") ?? null,
      },
    });
  });
}
