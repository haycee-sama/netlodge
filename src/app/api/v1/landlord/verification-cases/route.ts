/**
 * GET  /api/v1/landlord/verification-cases — list the landlord's verification cases.
 * POST /api/v1/landlord/verification-cases — create a new landlord verification case.
 *
 * A verification case is the container for a KYC submission. When created,
 * it transitions the landlord_profiles.verification_status from 'not_submitted'
 * to 'pending'. Documents are then uploaded against the case via
 * POST /api/v1/landlord/documents.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET — list the landlord's verification cases with their documents. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:verification-cases:get`, "read");
    if (rl) return rl;

    const supabase = await createTypedClient();
    const { data, error } = await supabase
      .from("verification_cases")
      .select(`
        id, entity_type, status, submitted_at, reviewed_at, reviewed_by, decision_notes, created_at, updated_at,
        verification_documents ( id, evidence_type, storage_path, uploaded_by, created_at )
      `)
      .eq("entity_user_id", profileId)
      .eq("entity_type", "landlord")
      .order("created_at", { ascending: false });

    if (error) return fail("internal_error", "Lookup failed");
    return ok(data ?? []);
  });
}

/** POST — create a new landlord verification case.
 *  Only allowed when no active (pending/under_review/resubmission_required) case exists. */
export function POST() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:landlord:verification-cases:create`, "mutation");
    if (rl) return rl;

    const supabase = await createTypedClient();

    // Check for an existing active case
    const { data: active, error: activeLookupError } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("entity_user_id", profileId)
      .eq("entity_type", "landlord")
      .in("status", ["pending", "under_review", "resubmission_required"])
      .maybeSingle();

    if (activeLookupError) {
      return fail("internal_error", "Could not verify existing verification case");
    }

    if (active) {
      return fail("conflict", `You already have an active verification case (status: ${active.status}). Wait for it to be reviewed before creating a new one.`);
    }

    // Create the new case
    const now = new Date().toISOString();
    const { data: newCase, error } = await supabase
      .from("verification_cases")
      .insert({
        entity_type: "landlord",
        entity_user_id: profileId,
        status: "pending",
        submitted_at: now,
      })
      .select("id, status, submitted_at")
      .single();

    if (error?.code === "23505") {
      return fail("conflict", "An active verification case already exists for this account.");
    }
    if (error || !newCase) return fail("internal_error", "Could not create verification case");

    // Update landlord_profiles.verification_status to 'pending'
    await supabase
      .from("landlord_profiles")
      .update({ verification_status: "pending", updated_at: now })
      .eq("user_id", profileId);

    // Audit
    await supabase.rpc("log_audit_event", {
      p_action: "landlord.verification_case_created",
      p_resource_type: "verification_case",
      p_resource_id: newCase.id,
      p_severity: "info",
    });

    return created(newCase);
  });
}
