import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/verification — authenticated user's verification overview. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:overview:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Get all verification cases for this user (RLS: entity_user_id = self)
    const { data: cases } = await supabase
      .from("verification_cases")
      .select("id, entity_type, status, submitted_at, reviewed_at, created_at")
      .eq("entity_user_id", profileId)
      .order("created_at", { ascending: false });
    const all = cases ?? [];
    const byStatus = {
      pending: all.filter((c) => c.status === "pending" || c.status === "not_submitted").length,
      under_review: all.filter((c) => c.status === "under_review").length,
      approved: all.filter((c) => c.status === "approved").length,
      rejected: all.filter((c) => c.status === "rejected").length,
      resubmission_required: all.filter((c) => c.status === "resubmission_required").length,
    };
    // Get role-specific verification statuses
    const { data: student } = await supabase.from("student_profiles").select("verification_status, verified_at").eq("user_id", profileId).maybeSingle();
    const { data: landlord } = await supabase.from("landlord_profiles").select("verification_status, verified_at").eq("user_id", profileId).maybeSingle();
    const { data: agent } = await supabase.from("agent_profiles").select("verification_status, verified_at").eq("user_id", profileId).maybeSingle();
    return ok({
      cases_total: all.length,
      by_status: byStatus,
      role_verification: {
        student: student ?? null,
        landlord: landlord ?? null,
        agent: agent ?? null,
      },
    });
  });
}
