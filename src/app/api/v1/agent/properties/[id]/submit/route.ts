/**
 * POST /api/v1/agent/properties/[id]/submit — submit an assigned property
 * for verification. The agent must hold an active listing_agent assignment.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id: propertyId } = await params;
    const parsedId = uuidSchema.safeParse(propertyId);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");

    const { profileId } = await requireActiveAssignment(parsedId.data, "listing_agent");
    const rl = await enforceRateLimit(`${profileId}:agent:property:submit`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: prop, error: fetchErr } = await supabase
      .from("properties")
      .select("id, status")
      .eq("id", parsedId.data)
      .maybeSingle();
    if (fetchErr) return fail("internal_error", "Could not load property");
    if (!prop) return fail("not_found", "Resource not available");
    if (prop.status !== "draft" && prop.status !== "unpublished") {
      return fail("conflict", "Only draft or unpublished properties can be submitted");
    }

    const { data: updated, error: updateErr } = await supabase
      .from("properties")
      .update({ status: "pending_verification", updated_at: new Date().toISOString() })
      .eq("id", parsedId.data)
      .in("status", ["draft", "unpublished"])
      .select("id")
      .maybeSingle();
    if (updateErr) return fail("internal_error", "Property submission failed");
    if (!updated) return fail("conflict", "Property status changed; reload and try again");

    const { data: caseRow, error: caseErr } = await supabase
      .from("verification_cases")
      .insert({
        entity_type: "property",
        entity_property_id: parsedId.data,
        status: "pending",
        submitted_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (caseErr || !caseRow) {
      const { error: rollbackErr } = await supabase
        .from("properties")
        .update({ status: prop.status, updated_at: new Date().toISOString() })
        .eq("id", parsedId.data)
        .eq("status", "pending_verification");
      if (rollbackErr) {
        console.error("Agent property submission rollback failed", {
          propertyId: parsedId.data,
          error: rollbackErr.message,
        });
      }
      return fail("internal_error", "Could not create verification case; property submission was not completed");
    }

    await supabase.rpc("log_audit_event", {
      p_action: "property.submitted_for_verification",
      p_resource_type: "property",
      p_resource_id: parsedId.data,
      p_severity: "info",
    });

    return ok({
      submitted: true,
      property_id: parsedId.data,
      status: "pending_verification",
      verification_case_id: caseRow.id,
    });
  });
}
