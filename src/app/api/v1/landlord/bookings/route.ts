/**
 * GET /api/v1/landlord/bookings — list bookings for properties the
 * authenticated landlord owns.
 * ===========================================================================
 * Phase 6 §8. RLS: bookings_select_own_or_manager — landlord sees bookings
 * for properties they own (via owns_property()).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum([
    "draft", "pending_payment", "payment_processing", "confirmed",
    "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired",
  ]).optional(),
  property_id: z.string().uuid().optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.bookings.read_managed");
    const rl = await enforceRateLimit(`${profileId}:landlord:bookings:list`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }

    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    const to = from + parsed.data.per_page - 1;

    // RLS filters to bookings on properties the landlord owns.
    let query = supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, cancelled_at,
        student_id,
        properties!inner ( id, name, slug ),
        booking_items ( unit_id, unit_name_snapshot, unit_type_snapshot, rent_kobo_snapshot ),
        booking_cost_breakdowns ( total_kobo, currency )
      `, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, to);

    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    if (parsed.data.property_id) query = query.eq("property_id", parsed.data.property_id);

    const { data, error, count } = await query;
    if (error) return fail("internal_error", "Lookup failed");

    return ok(data ?? [], {
      pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 },
    });
  });
}
