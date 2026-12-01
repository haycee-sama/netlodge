/**
 * GET /api/v1/agent/bookings — read-only bookings for properties where the
 * agent has an active, approved assignment.
 * ===========================================================================
 * Phase 6 §9. RLS: bookings_select_own_or_manager — agent sees bookings for
 * assigned properties via has_active_assignment(). The agent CANNOT cancel,
 * check in, check out, or modify any booking — no POST/PUT/PATCH/DELETE
 * handlers exist on this route.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { paginationQuerySchema } from "@/lib/api/validation";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = paginationQuerySchema.extend({
  status: z.enum([
    "draft", "pending_payment", "payment_processing", "confirmed",
    "checked_in", "occupied", "checked_out", "completed", "cancelled", "expired",
  ]).optional(),
  property_id: z.string().uuid().optional(),
}).strict();

export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.bookings.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:bookings:list`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
    if (!parsed.success) {
      return fail("validation_failed", "Invalid query parameters", { details: parsed.error.issues });
    }

    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;

    const supabase = await createTypedClient();
    const from = (page - 1) * perPage;
    const to = from + perPage - 1;

    // RLS filters to bookings on properties the agent is actively assigned to.
    let query = supabase
      .from("bookings")
      .select(`
        id, reference, status, check_in_date, check_out_date, rental_period,
        hold_expires_at, created_at, cancelled_at,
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
      pagination: { page: page, perPage: perPage, total: count ?? 0 },
    });
  });
}
