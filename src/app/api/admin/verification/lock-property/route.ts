import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/verification/lock-property
 * 
 * Locks or unlocks a property's structure (floors + rooms).
 * Only verification_officer and super_admin can do this.
 * 
 * Body: { propertyId, locked (boolean), reason? }
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "property-lock", { capacity: 10, refillPerSecond: 1 });
  if (sec) return sec;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  // Verify role
  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const userRoles = (roles ?? []).map((r: any) => r.role as string);
  if (!userRoles.includes("verification_officer") && !userRoles.includes("super_admin")) {
    return NextResponse.json({ error: "Not authorized — verification_officer or super_admin role required" }, { status: 403 });
  }

  let body: { propertyId?: string; locked?: boolean; reason?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  if (!body.propertyId) return NextResponse.json({ error: "propertyId is required" }, { status: 400 });
  if (typeof body.locked !== "boolean") return NextResponse.json({ error: "locked (boolean) is required" }, { status: 400 });

  const { error: updateError } = await supabase
    .from("properties")
    .update({
      structure_locked: body.locked,
      lock_reason: body.reason ?? null,
    })
    .eq("id", body.propertyId);

  if (updateError) return NextResponse.json({ error: sanitizeMessage(updateError.message) }, { status: 500 });

  return NextResponse.json({
    success: true,
    propertyId: body.propertyId,
    locked: body.locked,
    message: body.locked ? "Property structure locked. Landlord cannot add/remove floors or rooms." : "Property structure unlocked.",
  });
}
