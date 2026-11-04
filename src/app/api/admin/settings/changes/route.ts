import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { fetchPlatformSettingChanges } from "@/lib/supabase/admin-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * GET /api/admin/settings/changes
 *
 * List pending and historical platform setting changes. super_admin only.
 *
 * Query params:
 *   status?: 'pending' | 'approved' | 'rejected' | 'applied' | 'failed' | 'all'
 *   limit?: number (default 50, max 200)
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "admin-settings-changes", {
    capacity: 30,
    refillPerSecond: 2,
  });
  if (sec) return sec;

  const sp = request.nextUrl.searchParams;
  const result = await fetchPlatformSettingChanges(
    {
      status: sp.get("status") ?? undefined,
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    },
    request,
  );

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
