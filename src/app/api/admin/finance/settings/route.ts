import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/finance/settings
 *
 * Returns finance-related platform settings (fee rates, thresholds, etc.).
 * finance_admin or super_admin only.
 *
 * Sensitive values (secrets, API keys, passwords) are filtered out — only
 * settings in categories 'fees', 'payouts', 'security', 'commission' are
 * returned.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-finance-settings", { capacity: 30, refillPerSecond: 2 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify finance_admin or super_admin role
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("finance_admin") && !userRoles.includes("super_admin")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Fetch only finance-related settings (exclude secrets)
  const { data, error } = await supabase
    .from("platform_settings")
    .select("key, label, description, value, unit, category")
    .in("category", ["commission", "payments", "security", "operations"])
    .order("category")
    .order("key");

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  // Filter out any sensitive keys that might have leaked into these categories
  const sensitivePattern = /secret|password|token|api_key|sk_live|sk_test/i;
  const safeItems = (data ?? []).filter((s: any) => !sensitivePattern.test(s.key));

  return NextResponse.json({ items: safeItems });
}
