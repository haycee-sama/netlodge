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
 * PRICING IS PUBLIC: unauthenticated visitors can see the fee breakdown so
 * they can decide whether to register. The renewal check is skipped for
 * unauthenticated callers (student_id = null → first-booking pricing).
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
import { getCurrentUser } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { createAdminClient } from "@/lib/supabase/admin";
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
    // Pricing is PUBLIC — unauthenticated visitors can see the breakdown
    // so they can decide whether to register. If authenticated, use the
    // profile ID for the renewal check; if not, pass null (first-booking
    // pricing, no renewal waiver).
    const auth = await getCurrentUser();
    const profileId = auth?.profileId ?? null;
    // Rate limit by profileId (authenticated) or IP (unauthenticated).
    const rlKey = profileId ?? (request.headers.get("x-forwarded-for") ?? "anonymous").split(",")[0].trim();
    const rl = await enforceRateLimit(`${rlKey}:student:bookings:pricing`, "read");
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

    // Pick the right Supabase client for the caller's auth state:
    //  - Authenticated → use the cookie-bound typed client (RLS-scoped to
    //    the user, RPC runs as `authenticated`).
    //  - Unauthenticated → use the service-role admin client. The RPC is
    //    SECURITY DEFINER and explicitly handles `p_student_id IS NULL`
    //    (skips the renewal check → first-booking pricing, full finding
    //    fee). The `get_booking_pricing` function is only granted to
    //    `authenticated` and `service_role` (revoked from `anon`/`public`),
    //    so an anon client would get a permission error → 500. Using the
    //    service-role client is the correct way to expose PUBLIC pricing.
    //    No authorization is bypassed: the RPC only returns pricing
    //    breakdowns (kobo amounts + rate %) which are already public via
    //    the property/unit detail pages.
    const supabase = profileId
      ? await createTypedClient()
      : createAdminClient();

    // Call the SECURITY DEFINER RPC. For authenticated callers, p_student_id
    // is the profile ID (used for the same-property renewal check). For
    // unauthenticated callers, p_student_id is null → the RPC skips the
    // renewal check and returns first-booking pricing (full finding fee).
    // Cast result to any because database.types.ts doesn't properly declare
    // the RPC's return type (the fields exist in the live DB function but
    // the generated types are stale).
    const rpcResult = await supabase.rpc("get_booking_pricing", {
      p_unit_id: parsed.data.unit_id,
      p_check_in: checkIn,
      p_check_out: checkOut,
      p_rental_period: parsed.data.rental_period,
      p_student_id: profileId,
    } as any);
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
