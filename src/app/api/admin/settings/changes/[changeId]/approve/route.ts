import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { approveSettingChange } from "@/lib/supabase/admin-service";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/admin/settings/changes/[changeId]/approve
 *
 * Approve and apply a pending platform setting change.
 *
 * Authorization:
 *   - Caller must be super_admin (enforced by approveSettingChange → RPC)
 *   - For high-impact changes (requires_dual_approval=true), the approver
 *     must be a DIFFERENT super_admin than the submitter. The RPC enforces
 *     this server-side.
 *
 * Body (optional):
 *   { reviewNotes?: string }
 *
 * Side effects (all atomic in the approve_setting_change RPC):
 *   - platform_settings_changes.status → 'applied'
 *   - platform_settings.value updated to new_value
 *   - platform_settings.updated_by set to approver
 *   - audit_logs entry created
 *   - review_notes + reviewed_at + reviewed_by recorded
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ changeId: string }> },
) {
  const sec = await securityCheck(request, "admin-settings-approve", {
    capacity: 10,
    refillPerSecond: 1,
  });
  if (sec) return sec;

  const { changeId } = await params;
  if (!changeId) {
    return NextResponse.json({ error: "changeId is required" }, { status: 400 });
  }

  let body: { reviewNotes?: string } = {};
  try {
    body = await request.json();
  } catch {
    // Body is optional — empty body is OK
  }

  const result = await approveSettingChange(changeId, body.reviewNotes, request);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    ...result.data,
    message: "Change approved and applied to platform_settings.",
  });
}
