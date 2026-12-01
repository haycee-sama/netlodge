/**
 * GET /api/v1/student/payments — list the authenticated student's payment
 * attempts (joined with booking + property + unit).
 *
 * The underlying table is `payment_attempts` (not `payments` — that table
 * doesn't exist in the schema). Each row is mapped to the
 * `PaymentWithBooking` shape so the same client components and PDF
 * generator can consume it.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { paginationQuerySchema } from "@/lib/api/validation";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const listQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["initialized", "pending", "processing", "success", "failed", "abandoned", "reversed"]).optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("student.bookings.read_own");
    const rl = await enforceRateLimit(`${profileId}:student:payments:list`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = listQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }

    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;

    const supabase = await createTypedClient();
    const from = (page - 1) * perPage;
    const to = from + perPage - 1;

    let query = supabase
      .from("payment_attempts")
      .select(`
        id, reference, status, amount_kobo, currency, provider_verified_at,
        provider_response, reconciliation_status, failure_reason,
        created_at, updated_at, booking_id, student_id,
        bookings!inner (
          id, reference, check_in_date, check_out_date,
          booking_cost_breakdowns ( rent_kobo, caution_fee_kobo, service_fee_kobo, total_kobo ),
          booking_items ( unit_id, unit_name_snapshot ),
          properties ( id, name, slug, public_address_line, address, city )
        )
      `, { count: "exact" })
      .eq("student_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (parsed.data.status) query = query.eq("status", parsed.data.status);

    const { data, error, count } = await query;
    if (error) return fail("internal_error", "Lookup failed");

    // Map payment_attempts rows → PaymentWithBooking shape expected by the
    // client. There is no `fee_kobo`/`net_kobo`/`channel` column on
    // payment_attempts, so those default to 0 / "card".
    const items = (data ?? []).map((row: any) => {
      const booking = row.bookings;
      const cost = booking?.booking_cost_breakdowns?.[0];
      const unit = booking?.booking_items?.[0];
      const property = booking?.properties;
      const providerResponse = row.provider_response as any;
      return {
        id: row.id,
        reference: row.reference,
        gateway_reference: providerResponse?.data?.reference ?? providerResponse?.reference ?? null,
        booking_id: row.booking_id,
        student_id: row.student_id,
        amount_kobo: row.amount_kobo,
        fee_kobo: 0,
        net_kobo: row.amount_kobo,
        currency: row.currency ?? "NGN",
        channel: providerResponse?.data?.channel ?? providerResponse?.channel ?? "card",
        status: row.status,
        confirmed_by_backend: row.provider_verified_at != null,
        initiated_at: row.created_at,
        confirmed_at: row.provider_verified_at,
        failure_reason: row.failure_reason,
        receipt_url: null,
        bookings: booking
          ? {
              id: booking.id,
              reference: booking.reference,
              property_id: property?.id ?? "",
              check_in: booking.check_in_date,
              check_out: booking.check_out_date,
              base_rent_kobo: cost?.rent_kobo ?? null,
              caution_deposit_kobo: cost?.caution_fee_kobo ?? null,
              service_fee_kobo: cost?.service_fee_kobo ?? null,
              total_kobo: cost?.total_kobo ?? null,
              rentable_units: unit ? { id: unit.unit_id, identifier: unit.unit_name_snapshot } : undefined,
              properties: property
                ? {
                    id: property.id,
                    name: property.name,
                    slug: property.slug,
                    public_address_line: property.public_address_line ?? property.address ?? property.city ?? null,
                  }
                : undefined,
            }
          : undefined,
      };
    });

    return ok(items, {
      pagination: { page: page, perPage: perPage, total: count ?? 0 },
    });
  });
}
