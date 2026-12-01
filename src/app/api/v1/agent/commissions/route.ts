/**
 * GET /api/v1/agent/commissions — list own commission records.
 * ===========================================================================
 * Phase 4: closes the gap from the audit — agent commissions frontend page
 * existed but had no API route. Commissions are derived from
 * booking_financial_allocations where referrer_user_id = profileId AND
 * referrer_attributed = true. The finding_fee (10% of rent) is the
 * commission amount.
 *
 * Permission: agent.commissions.read_own (added in Phase 3 migration 0073).
 *
 * RLS: booking_financial_allocations are readable by the referrer when
 * referrer_user_id = self_profile_id() (via the financial ledger RLS).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.commissions.read_own");
    const rl = await enforceRateLimit(`${profileId}:agent:commissions:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "20", 10) || 20, 50);

    const supabase = await createTypedClient();
    const { data, error } = await (supabase as any)
      .from("booking_financial_allocations")
      .select(`
        id, booking_id, finding_fee_kobo, total_kobo, rent_kobo,
        referrer_attributed, created_at,
        bookings!inner (
          reference, status, property_id,
          properties ( name, slug )
        )
      `)
      .eq("referrer_user_id", profileId)
      .eq("referrer_attributed", true)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("[agent/commissions] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }

    // Summarize commission stats
    const items = data ?? [];
    const totalEarned = items.reduce((sum: number, a: any) => sum + (a.finding_fee_kobo ?? 0), 0);
    const totalPending = items.filter((a: any) => a.bookings?.status !== "completed").reduce((sum: number, a: any) => sum + (a.finding_fee_kobo ?? 0), 0);

    return ok(items, {
      pagination: { page: 1, perPage: limit, total: items.length },
      summary: {
        total_commissions_kobo: totalEarned,
        pending_commissions_kobo: totalPending,
        count: items.length,
      },
    });
  });
}
