import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/finance/dashboard
 * Returns aggregated finance dashboard metrics for admin UI.
 * Requires finance_admin or super_admin role.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "finance-dashboard", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const isAuthorized = (roles ?? []).some((r: { role: string }) => ["finance_admin", "super_admin"].includes(r.role));
  if (!isAuthorized) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

  const { data: metrics, error } = await supabase.rpc("get_finance_dashboard_metrics");
  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  return NextResponse.json({ metrics });
}
