import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/dsar/[id]/reject
 *
 * Transitions a DSAR to rejected by calling the reject_dsar RPC
 * (SECURITY DEFINER). A non-empty rejection reason is required by the RPC.
 *
 * Body: { rejectionReason: string } (required, non-empty)
 * Returns: { success: true, newStatus: "rejected" }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sec = await securityCheck(request, "admin-dsar-reject", { capacity: 10, refillPerSecond: 0.5 });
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

  let body: { rejectionReason?: string };
  try {
    body = (await request.json()) as { rejectionReason?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const reason = typeof body.rejectionReason === "string" ? body.rejectionReason.trim() : "";
  if (!reason) {
    return NextResponse.json(
      { error: "rejectionReason is required and must not be empty" },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc("reject_dsar", {
    p_request_id: id,
    p_rejection_reason: reason,
  });

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }

  const newStatus = typeof data === "string" ? data : "rejected";

  return NextResponse.json({ success: true, newStatus });
}
