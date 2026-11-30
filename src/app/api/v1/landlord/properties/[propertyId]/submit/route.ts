/**
 * POST /api/v1/landlord/properties/[propertyId]/submit
 *
 * Submits a draft property for verification. Transitions the property
 * status from 'draft' to 'pending_verification'. Only the property
 * owner (or an assigned property manager) can call this.
 *
 * The blueprint defines a `landlord.properties.submit_verification`
 * permission (migration 0010) — this route is the only place it is
 * enforced, because the PATCH route deliberately excludes `status`
 * from its allowlist (landlords cannot self-publish).
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePropertyManagement } from "@/lib/auth/authorization";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    // Require both property management (ownership/assignment) AND the
    // dedicated submit_verification permission.
    const { profileId } = await requirePropertyManagement(propertyId);
    const perm = await requirePermission("landlord.properties.submit_verification");
    // perm.profileId is the same as profileId — both derive from the session.
    void perm;
    const rl = await enforceRateLimit(`${profileId}:landlord:property:submit`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // Fetch current status — only draft properties can be submitted.
    const { data: prop, error: fetchErr } = await supabase
      .from("properties")
      .select("id, status, name")
      .eq("id", propertyId)
      .maybeSingle();
    if (fetchErr || !prop) return fail("not_found", "Resource not available");

    if (prop.status !== "draft") {
      return fail("conflict", `Property cannot be submitted from status '${prop.status}'. Only draft properties can be submitted for verification.`);
    }

    // Transition to pending_verification.
    const { error: updateErr } = await supabase
      .from("properties")
      .update({ status: "pending_verification", updated_at: new Date().toISOString() })
      .eq("id", propertyId)
      .eq("status", "draft"); // belt-and-braces: only update if still draft

    if (updateErr) { console.error("[landlord/properties/submit] update failed", { propertyId, code: updateErr.code, message: updateErr.message }); return fail("internal_error", "Submission failed"); }

    // Create a verification_cases row so verification officers can review
    // the property submission in their queue. entity_type='property' links
    // the case to this specific property via entity_property_id.
    const now = new Date().toISOString();
    const { data: caseRow, error: caseErr } = await supabase
      .from("verification_cases")
      .insert({
        entity_type: "property",
        entity_user_id: profileId,
        entity_property_id: propertyId,
        status: "pending",
        submitted_at: now,
      })
      .select("id")
      .single();

    // Audit the state transition (and the case creation if it succeeded).
    await supabase.rpc("log_audit_event", {
      p_action: "property.submitted_for_verification",
      p_resource_type: "property",
      p_resource_id: propertyId,
      p_severity: "info",
    });

    if (caseErr) {
      // Non-fatal — the property status was updated; the case creation
      // failure is logged but doesn't block the submission.
      console.warn(`verification_cases insert failed for property ${propertyId}: ${caseErr.message}`);
    }

    return ok({
      submitted: true,
      property_id: propertyId,
      status: "pending_verification",
      verification_case_id: caseRow?.id ?? null,
    });
  });
}
