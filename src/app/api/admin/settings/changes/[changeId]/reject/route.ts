import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { rejectSettingChange } from "@/lib/supabase/admin-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/settings/changes/[changeId]/reject
 *
 * Reject a pending platform setting change with a reason.
 *
 * Authorization:
 *   - Caller must be super_admin (enforced by rejectSettingChange → RPC)
 *   - For high-impact changes (requires_dual_approval=true), the rejecter
 *     must differ from the submitter. The RPC enforces this server-side.
 *
 * Body:
 *   { reviewNotes: string }  // required — rejection reason
 *
 * Side effects (atomic in the reject_setting_change RPC):
 *   - platform_settings_changes.status → 'rejected'
 *   - review_notes + reviewed_at + reviewed_by recorded
 *   - audit_logs entry created
 *   - platform_settings.value unchanged
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ changeId: string }> },
) {
  const sec = await securityCheck(request, "admin-settings-reject", {
    capacity: 10,
    refillPerSecond: 1,
  });
  if (sec) return sec;

  const { changeId } = await params;
  if (!changeId) {
    return NextResponse.json({ error: "changeId is required" }, { status: 400 });
  }

  let body: { reviewNotes?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.reviewNotes || !body.reviewNotes.trim()) {
    return NextResponse.json(
      { error: "reviewNotes (rejection reason) is required" },
      { status: 400 },
    );
  }

  const result = await rejectSettingChange(changeId, body.reviewNotes, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    ...result.data,
    message: "Change rejected. platform_settings.value is unchanged.",
  });
}
