import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/dsar/[id]/fulfill
 *
 * Transitions a DSAR from pending/processing -> fulfilled by calling the
 * fulfill_dsar RPC (SECURITY DEFINER). Sets fulfilled_at, fulfilled_by, and
 * optionally stores the export bundle path and fulfillment notes.
 *
 * Body: { exportStoragePath?: string, notes?: string }
 * Returns: { success: true, newStatus: "fulfilled" }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sec = await securityCheck(request, "admin-dsar-fulfill", { capacity: 10, refillPerSecond: 0.5 });
  if (sec) return sec;

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: { role: string }) => r.role);
  if (!userRoles.includes("super_admin") && !userRoles.includes("support_staff")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { exportStoragePath?: string; notes?: string };
  try {
    body = (await request.json()) as { exportStoragePath?: string; notes?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const exportStoragePath =
    typeof body.exportStoragePath === "string" && body.exportStoragePath.trim()
      ? body.exportStoragePath.trim()
      : null;
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;

  const { data, error } = await supabase.rpc("fulfill_dsar", {
    p_request_id: id,
    p_export_storage_path: exportStoragePath,
    p_notes: notes,
  });

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  const newStatus = typeof data === "string" ? data : "fulfilled";

  return NextResponse.json({ success: true, newStatus });
}
