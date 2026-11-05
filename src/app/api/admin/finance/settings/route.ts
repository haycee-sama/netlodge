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
    .in("category", ["commission", "payments", "security", "operations", "booking"])
    .order("category")
    .order("key");

  if (error) return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });

  // Filter out any sensitive keys that might have leaked into these categories
  const sensitivePattern = /secret|password|token|api_key|sk_live|sk_test/i;
  const safeItems = (data ?? []).filter((s: any) => !sensitivePattern.test(s.key));

  return NextResponse.json({ items: safeItems });
}

/**
 * PATCH /api/admin/finance/settings
 *
 * Updates a single platform setting value. Super admin only.
 * The change is audit-logged.
 *
 * Body: { key, value }
 */
export async function PATCH(request: NextRequest) {
  const sec = await securityCheck(request, "admin-finance-settings-update", { capacity: 5, refillPerSecond: 0.2, failClosed: true });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify super_admin role only (finance_admin cannot change settings)
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("super_admin")) {
    return NextResponse.json({ error: "Only super admins can modify fee settings" }, { status: 403 });
  }

  let body: { key?: string; value?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.key?.trim() || !body.value?.trim()) {
    return NextResponse.json({ error: "key and value are required" }, { status: 400 });
  }

  // Prevent updating sensitive keys
  const sensitivePattern = /secret|password|token|api_key|sk_live|sk_test/i;
  if (sensitivePattern.test(body.key)) {
    return NextResponse.json({ error: "Cannot modify sensitive settings" }, { status: 400 });
  }

  // Validate value length
  if (body.value.length > 100) {
    return NextResponse.json({ error: "Value must be 100 characters or less" }, { status: 400 });
  }

  // Fetch the old value for audit
  const { data: oldSetting } = await supabase
    .from("platform_settings")
    .select("value, label")
    .eq("key", body.key)
    .single();

  if (!oldSetting) {
    return NextResponse.json({ error: "Setting not found" }, { status: 404 });
  }

  // Update the setting
  const { error: updateError } = await supabase
    .from("platform_settings")
    .update({ value: body.value, updated_at: new Date().toISOString(), updated_by: user.id })
    .eq("key", body.key);

  if (updateError) return NextResponse.json({ error: sanitizeMessage(updateError.message) }, { status: 500 });

  // Audit log the change
  const { createAdminClient } = await import("@/lib/supabase/admin");
  await createAdminClient().from("audit_logs").insert({
    actor_id: user.id,
    action: "platform_setting_updated",
    target_type: "system",
    target_id: body.key,
    before_state: { value: oldSetting.value },
    after_state: { value: body.value },
    reason: `Super admin updated ${oldSetting.label || body.key} from "${oldSetting.value}" to "${body.value}"`,
  });

  return NextResponse.json({ success: true, key: body.key, oldValue: oldSetting.value, newValue: body.value });
}
