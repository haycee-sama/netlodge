import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/finance/payouts
 * Returns payout list with details for admin UI.
 * Query params: status (filter), limit, offset
 *
 * Requires finance_admin or super_admin role.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-payouts", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAuthorized = (roles ?? []).some((r: { role: string }) => ["finance_admin", "super_admin"].includes(r.role));
  if (!isAuthorized) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const limit = parseInt(searchParams.get("limit") ?? "50");
  const offset = parseInt(searchParams.get("offset") ?? "0");

  const { data: payouts, error } = await supabase.rpc("get_all_payouts_summary", {
    p_limit: limit,
    p_offset: offset,
    p_status: status,
  });

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  return NextResponse.json({ payouts: payouts ?? [] });
}

/**
 * POST /api/finance/payouts — REMOVED
 * 
 * This legacy endpoint bypassed eligibility-flag checks (missing_bank_account,
 * unverified_bank_account) that the proper route at
 * /api/admin/finance/payouts/[payoutId]/approve enforces.
 * 
 * Use POST /api/admin/finance/payouts/[payoutId]/approve instead.
 */
export async function POST() {
  return NextResponse.json({
    error: "This endpoint has been removed. Use /api/admin/finance/payouts/[payoutId]/approve instead.",
  }, { status: 410 });
}
