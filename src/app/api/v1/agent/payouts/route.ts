/**
 * GET /api/v1/agent/payouts — list own payout requests.
 * ===========================================================================
 * Phase 4: closes the gap from the audit — agent payouts frontend page
 * existed but had no API route. Agents (as referrers) can request payouts
 * via POST /api/v1/referrer/finance/payouts; this route lets them list
 * their own payout history.
 *
 * Permission: agent.payouts.read_own (added in Phase 3 migration 0073).
 *
 * RLS: payout_requests are readable by the requester
 * (request_user_id = self_profile_id()).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.payouts.read_own");
    const rl = await enforceRateLimit(`${profileId}:agent:payouts:list`, "read"); if (rl) return rl;
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "20", 10) || 20, 50);

    const supabase = await createTypedClient();
    let query = supabase
      .from("payout_requests")
      .select(`
        id, amount_kobo, currency, status, party_type,
        requested_at, reviewed_at, rejection_reason, cancellation_reason,
        bank_account_ref, notes, created_at, updated_at
      `, { count: "exact" })
      .eq("request_user_id", profileId)
      .eq("party_type", "referrer")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status) query = query.eq("status", status as any);

    const { data, count, error } = await query;
    if (error) {
      console.error("[agent/payouts] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }

    const items = data ?? [];
    const totalRequested = items.reduce((sum: number, p: any) => sum + (p.amount_kobo ?? 0), 0);
    const totalPaid = items.filter((p: any) => p.status === "executed").reduce((sum: number, p: any) => sum + (p.amount_kobo ?? 0), 0);

    return ok(items, {
      pagination: { page: 1, perPage: limit, total: count ?? 0 },
      summary: {
        total_requested_kobo: totalRequested,
        total_paid_kobo: totalPaid,
        pending_count: items.filter((p: any) => p.status === "pending").length,
      },
    });
  });
}
