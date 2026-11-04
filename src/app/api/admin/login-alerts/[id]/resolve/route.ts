import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/login-alerts/[id]/resolve
 *
 * Marks a login_alert as resolved. Sets:
 *   - resolved_at = now()
 *   - resolved_by = current user id
 *   - resolution_notes = provided notes (or null)
 *
 * Accessible to super_admin and support_staff. RLS also enforces UPDATE
 * access on the database side.
 *
 * Body: { resolutionNotes?: string }
 * Returns: { success: true }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const sec = await securityCheck(request, "admin-login-alert-resolve", {
    capacity: 10,
    refillPerSecond: 0.5,
  });
  if (sec) return sec;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Verify super_admin OR support_staff role
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: { role: string }) => r.role);
  if (!userRoles.includes("super_admin") && !userRoles.includes("support_staff")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { resolutionNotes?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const notes =
    typeof body.resolutionNotes === "string" && body.resolutionNotes.trim()
      ? body.resolutionNotes.trim().slice(0, 2000)
      : null;

  const { error } = await supabase
    .from("login_alerts")
    .update({
      resolved_at: new Date().toISOString(),
      resolved_by: user.id,
      resolution_notes: notes,
    })
    .eq("id", id)
    .is("resolved_at", null); // can't resolve an already-resolved alert

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
