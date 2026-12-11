import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePropertyOwnership } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

/** GET/POST /api/v1/landlord/properties/:propertyId/verification */
export async function GET(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const { profileId } = await requirePropertyOwnership(propertyId);
    const rl = await enforceRateLimit(`${profileId}:landlord:property-verification:get`, "read");
    if (rl) return rl;
    const svc = serviceClient();
    const { data: verificationCase, error } = await svc.from("verification_cases")
      .select("id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("entity_type", "property").eq("entity_property_id", propertyId)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return fail("internal_error", "Could not load property verification.");
    if (!verificationCase) return ok({ verification_case: null, documents: [] });
    const { data: documents, error: docsError } = await svc.from("verification_documents")
      .select("id, evidence_type, review_status, review_reason, reviewed_at, created_at")
      .eq("verification_case_id", verificationCase.id)
      .order("created_at", { ascending: false });
    if (docsError) return fail("internal_error", "Could not load property evidence.");
    return ok({ verification_case: verificationCase, documents: documents ?? [] });
  });
}

export async function POST(_request: Request, { params }: { params: Promise<{ propertyId: string }> }) {
  return withErrorHandling(async () => {
    const { propertyId } = await params;
    const parsed = uuidSchema.safeParse(propertyId);
    if (!parsed.success) return fail("invalid_uuid", "Invalid property id.");
    const { profileId } = await requirePropertyOwnership(parsed.data);
    const rl = await enforceRateLimit(`${profileId}:landlord:property-verification:create`, "mutation");
    if (rl) return rl;
    const supabase = await createTypedClient();
    const { data: caseId, error } = await supabase.rpc("ensure_property_verification_case", { p_property_id: parsed.data });
    if (error) {
      if (error.code === "42501") return fail("missing_permission", "Only the verified property owner can prepare this verification case.");
      if (error.code === "55000") return fail("conflict", error.message);
      if (error.code === "P0002") return fail("not_found", "Property not found.");
      console.error("[landlord/property-verification] prepare failed", { propertyId: parsed.data, code: error.code, message: error.message });
      return fail("internal_error", "Could not prepare property verification.");
    }
    const svc = serviceClient();
    const { data } = await svc.from("verification_cases")
      .select("id, status, submitted_at, reviewed_at, decision_notes, created_at")
      .eq("id", caseId).single();
    if (!data) return fail("internal_error", "Property verification was prepared but could not be loaded.");
    return created(data);
  });
}
