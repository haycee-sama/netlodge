/**
 * GET /api/v1/student/bookings/[id]/receipt — return receipt data in the
 * PaymentWithBooking shape that the client-side jsPDF generator
 * (src/lib/utils/receipt-pdf.ts) consumes.
 *
 * The booking page calls this endpoint, then invokes
 * `downloadPaymentReceiptPdf()` in the browser to produce the actual PDF
 * with NetLodge branding, logo, full breakdown, etc.
 *
 * Returns JSON (not a PDF file) because jsPDF runs client-side and the
 * Vercel serverless function shouldn't need to ship puppeteer.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid booking id");
    // L-4: align with sibling student booking read routes (student/bookings/[id],
    // student/payments) which use requirePermission("student.bookings.read_own")
    // instead of the weaker requireAccountActive(). requirePermission() calls
    // requireAccountActive() internally, so this strictly strengthens the gate
    // (adds the permission check) without weakening it.
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:booking:receipt`, "read"); if (rl) return rl;

    // API-1C Batch 2: use the RLS-respecting typed client. The
    // bookings_select_own_or_manager policy scopes by student_id =
    // self_profile_id(); the joined booking_items /
    // booking_cost_breakdowns / payment_attempts tables inherit that
    // visibility. The explicit .eq("student_id", profileId) is
    // defense-in-depth. service-role was unnecessary here.
    const supabase = await createTypedClient();
    const { data: booking, error } = await supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        created_at, student_id,
        properties ( id, name, slug, public_address_line, address, city, state ),
        booking_items ( unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo, caution_fee_kobo, total_kobo, currency ),
        payment_attempts ( id, reference, gateway_reference, status, amount_kobo, fee_kobo, currency, channel, provider_verified_at, provider_response, created_at, updated_at )
      `)
      .eq("id", parsed.data)
      .eq("student_id", profileId)
      .maybeSingle();

    if (error || !booking) return fail("not_found", "Booking not available");

    // Only generate receipt for confirmed+ bookings
    if (!["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(booking.status)) {
      return fail("conflict", "Receipt only available for confirmed bookings");
    }

    // Pick the successful payment attempt — there should be exactly one for
    // a confirmed booking. Fall back to the most recent attempt if none are
    // marked success (defensive — shouldn't happen in practice).
    const attempts: any[] = (booking as any).payment_attempts ?? [];
    const successPayment =
      attempts.find((a) => a.status === "success") ??
      attempts.find((a) => a.status === "successful") ??
      attempts[0] ??
      null;

    const cost = (booking as any).booking_cost_breakdowns?.[0] ?? null;
    const unit = (booking as any).booking_items?.[0] ?? null;
    const property = (booking as any).properties ?? null;

    // Build the PaymentWithBooking shape expected by receipt-pdf.ts.
    // Field names are mapped from the DB columns to the receipt generator's
    // expected structure.
    const receipt = {
      id: successPayment?.id ?? booking.id,
      reference: successPayment?.reference ?? booking.reference,
      gateway_reference: successPayment?.gateway_reference ?? null,
      booking_id: booking.id,
      student_id: booking.student_id,
      amount_kobo: successPayment?.amount_kobo ?? cost?.total_kobo ?? 0,
      fee_kobo: successPayment?.fee_kobo ?? 0,
      net_kobo: (successPayment?.amount_kobo ?? cost?.total_kobo ?? 0) - (successPayment?.fee_kobo ?? 0),
      currency: successPayment?.currency ?? cost?.currency ?? "NGN",
      channel: successPayment?.channel ?? "card",
      status: successPayment?.status ?? "success",
      confirmed_by_backend: successPayment?.provider_verified_at != null,
      initiated_at: successPayment?.created_at ?? booking.created_at,
      confirmed_at: successPayment?.provider_verified_at ?? successPayment?.updated_at ?? null,
      failure_reason: null,
      receipt_url: null,
      bookings: {
        id: booking.id,
        reference: booking.reference,
        property_id: property?.id ?? null,
        check_in: booking.check_in_date,
        check_out: booking.check_out_date,
        base_rent_kobo: cost?.rent_kobo ?? unit?.rent_kobo_snapshot ?? null,
        caution_deposit_kobo: cost?.caution_fee_kobo ?? null,
        service_fee_kobo: cost?.service_fee_kobo ?? null,
        total_kobo: cost?.total_kobo ?? null,
        rentable_units: unit
          ? {
              id: unit.unit_id,
              identifier: unit.unit_name_snapshot,
            }
          : undefined,
        properties: property
          ? {
              id: property.id,
              name: property.name,
              slug: property.slug,
              public_address_line: property.public_address_line ?? property.address ?? [property.city, property.state].filter(Boolean).join(", "),
            }
          : undefined,
      },
    };

    return ok(receipt);
  });
}
