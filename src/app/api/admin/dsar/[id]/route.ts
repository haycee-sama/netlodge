import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/dsar/[id]
 *
 * Returns a single DSAR request with the requester's profile joined.
 * super_admin or support_staff only.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const sec = await securityCheck(request, "admin-dsar-detail", { capacity: 30, refillPerSecond: 2 });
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

  const { data, error } = await supabase
    .from("dsar_requests")
    .select("*, requester:profiles!user_id(email, first_name, last_name)")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: sanitizeMessage(error.message) }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "DSAR request not found" }, { status: 404 });
  }

  return NextResponse.json(data);
}
