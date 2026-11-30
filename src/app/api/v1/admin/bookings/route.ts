/**
 * GET /api/v1/admin/bookings — list all bookings (admin view).
 * ===========================================================================
 * Phase 4: closes the gap from the audit — no admin bookings list route
 * existed. Operations/super admins had no API to browse all bookings.
 *
 * Supports:
 *   ?status=confirmed   — filter by booking status
 *   ?limit=20           — max 100
 *
 * Permission: operations.bookings.read_all OR admin.properties.manage_all
 * (requirePermissionAnyOf).
 *
 * RLS: bookings_select_own_or_manager returns bookings the caller owns or
 * manages. For admins, the operations.properties.read_all branch in the
 * RLS policy returns all bookings.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

// Allowlist derived from the DB enum type public.booking_status (migration 0031).
const bookingStatusSchema = z.enum([
  "draft", "pending_payment", "payment_processing", "confirmed", "checked_in",
  "occupied", "checked_out", "completed", "cancelled", "expired",
]);

const querySchema = z.object({
  status: bookingStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "operations.bookings.read_all",
      "admin.properties.manage_all",
    );
    const rl = await enforceRateLimit(`${profileId}:admin:bookings:list`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const { status, page, per_page } = parsed.data;

    const supabase = await createTypedClient();
    const from = (page - 1) * per_page;
    let query = supabase
      .from("bookings")
      .select(`
        id, reference, status, student_id, property_id,
        check_in_date, check_out_date, created_at,
        booking_cost_breakdowns(total_kobo)
      `, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + per_page - 1);

    if (status) query = query.eq("status", status);

    const { data, count, error } = await query;
    if (error) { console.error("[admin/bookings] list query failed", { code: error.code, message: error.message }); return ok([], { pagination: { page, perPage: per_page, total: 0 } }); }
    return ok(data ?? [], { pagination: { page, perPage: per_page, total: count ?? 0 } });
  });
}
