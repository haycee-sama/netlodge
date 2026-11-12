/**
 * GET /api/v1/student/bookings/pricing — authoritative fee breakdown for a unit.
 * ===========================================================================
 * Calls the get_booking_pricing RPC (migration 0049) which computes:
 *   rent_kobo, service_fee_kobo, finding_fee_kobo, legal_fee_kobo,
 *   caution_fee_kobo, total_kobo, service_fee_rate_pct,
 *   finding_fee_rate_pct, referrer_user_id, fee_rule_version
 *
 * The student_id is derived from the authenticated session (never from the
 * request) so the same-property renewal check (has_prior_qualifying_booking)
 * is accurate. The client cannot inject a different student_id.
 *
 * Query params:
 *   unit_id (required, UUID)
 *   check_in (optional, YYYY-MM-DD — defaults to today)
 *   check_out (optional, YYYY-MM-DD — defaults to today + 365 days)
 *   rental_period (optional, enum — defaults to "annual")
 *
 * Returns: the pricing breakdown in kobo + rate percentages.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  unit_id: uuidSchema,
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  rental_period: z.enum(["annual", "quarterly", "semester", "monthly"]).default("annual"),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // Pricing is available to authenticated users (requireAuth, not
    // requireAccountActive) so pending-verification students can see
    // pricing before they're activated. Booking itself requires an active
    // account + student.bookings.create permission.
    const { profileId } = await requireAuth();
    const rl = await enforceRateLimit(`${profileId}:student:bookings:pricing`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid parameters", { details: parsed.error.issues });
    }

    // Default dates: today + 365 days (annual period)
    const today = new Date().toISOString().slice(0, 10);
    const todayPlus365 = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const checkIn = parsed.data.check_in ?? today;
    const checkOut = parsed.data.check_out ?? todayPlus365;

    const supabase = await createTypedClient();

    // Call the SECURITY DEFINER RPC. The student_id is passed from the
    // authenticated profile — the RPC uses it for the renewal check.
    // Cast result to any because database.types.ts doesn't properly declare
    // the RPC's return type (the fields exist in the live DB function but
    // the generated types are stale).
    const rpcResult = await supabase.rpc("get_booking_pricing", {
      p_unit_id: parsed.data.unit_id,
      p_check_in: checkIn,
      p_check_out: checkOut,
      p_rental_period: parsed.data.rental_period,
      p_student_id: profileId,
    });
    const error = rpcResult.error;
    const data = rpcResult.data as any;

    if (error) {
      const msg = error.message || "";
      if (/not authenticated/i.test(msg)) return fail("unauthenticated", "Authentication required");
      if (/unit not found/i.test(msg)) return fail("not_found", "Unit not found");
      return fail("internal_error", "Pricing calculation failed");
    }

    if (!data) {
      return fail("not_found", "Pricing not available for this unit");
    }

    // The RPC uses `return query select ...` which returns a TABLE.
    // The Supabase JS client returns this as an array — take the first row.
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return fail("not_found", "Pricing not available for this unit");
    }

    // The RPC returns a single row with kobo amounts + rate percentages.
    return ok({
      baseRentKobo: row.rent_kobo,
      additionalChargesKobo: 0, // no additional_charges table in current schema
      cautionDepositKobo: row.caution_fee_kobo,
      commissionRatePct: row.finding_fee_rate_pct,
      commissionKobo: row.finding_fee_kobo,
      serviceFeeRatePct: row.service_fee_rate_pct,
      serviceFeeKobo: row.service_fee_kobo,
      legalFeeRatePct: 0, // legal fee is landlord-defined (flat amount, not a rate)
      legalFeeKobo: row.legal_fee_kobo,
      totalKobo: row.total_kobo,
      periodDays: 365,
      rentalPeriod: row.rental_period ?? parsed.data.rental_period,
      isRenewal: row.finding_fee_kobo === 0,
    });
  });
}
