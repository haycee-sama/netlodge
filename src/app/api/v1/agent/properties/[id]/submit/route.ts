/**
 * POST /api/v1/agent/properties/[id]/submit — request landlord approval to
 * publish/update the property listing.
 *
 * This doesn't directly publish — it transitions the property to
 * 'pending_verification' and creates a verification_cases row so the
 * verification officer can review the agent's submission.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId } = await params;
    const { profileId } = await requireActiveAssignment(propertyId, "listing_agent");
    const rl = await enforceRateLimit(`${profileId}:agent:property:submit`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();

    // Fetch current property status
    const { data: prop, error: fetchErr } = await supabase
      .from("properties").select("id, status, name").eq("id", propertyId).maybeSingle();
    if (fetchErr || !prop) return fail("not_found", "Resource not available");

    if (prop.status !== "draft" && prop.status !== "unpublished") {
      return fail("conflict", `Property cannot be submitted from status '${prop.status}'. Only draft or unpublished properties can be submitted.`);
    }

    // Transition to pending_verification
    const { error: updateErr } = await supabase
      .from("properties").update({ status: "pending_verification", updated_at: new Date().toISOString() })
      .eq("id", propertyId).in("status", ["draft", "unpublished"]);
    if (updateErr) { console.error("[agent/properties/submit] update failed", { propertyId, code: updateErr.code, message: updateErr.message }); return fail("internal_error", "Submission failed"); }

    // Create a verification case
    const now = new Date().toISOString();
    const { data: caseRow } = await supabase
      .from("verification_cases")
      .insert({ entity_type: "property", entity_user_id: profileId, entity_property_id: propertyId, status: "pending", submitted_at: now })
      .select("id").single();

    await supabase.rpc("log_audit_event", { p_action: "property.submitted_for_verification", p_resource_type: "property", p_resource_id: propertyId, p_severity: "info" });

    return ok({ submitted: true, property_id: propertyId, status: "pending_verification", verification_case_id: caseRow?.id ?? null });
  });
}
