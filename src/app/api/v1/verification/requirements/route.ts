import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";

export const dynamic = "force-dynamic";

/** GET /api/v1/verification/requirements — verification requirements for the authenticated user. */
export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:requirements:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Determine which roles the user has
    const { data: roles, error: rolesError } = await supabase
      .from("user_roles")
      .select("roles(name)")
      .eq("user_id", profileId)
      .eq("status", "active");
    if (rolesError) return fail("internal_error", "Could not load verification roles");
    const roleNames = (roles ?? []).map((r) => r.roles?.name).filter(Boolean) as string[];
    // Build requirements based on roles (server-side definition)
    const requirements: Record<string, unknown> = {};
    if (roleNames.includes("student")) {
      requirements.student = {
        required_documents: [
          { evidence_type: "identity", description: "Government-issued ID (NIN, driver's license, or international passport)" },
          { evidence_type: "student_id", description: "Student ID card or admission letter" },
          { evidence_type: "address", description: "Proof of address (utility bill or bank statement)" },
        ],
        accepted_file_types: ["image/jpeg", "image/png", "application/pdf", "image/webp"],
        max_file_size_bytes: 4 * 1024 * 1024,
      };
    }
    if (roleNames.includes("landlord")) {
      requirements.landlord = {
        required_documents: [
          { evidence_type: "identity", description: "Government-issued ID (NIN slip/card, passport, or driver's licence)" },
        ],
        accepted_file_types: ["image/jpeg", "image/png", "application/pdf", "image/webp"],
        max_file_size_bytes: 4 * 1024 * 1024,
      };
    }
    if (roleNames.includes("landlord")) {
      requirements.property = {
        required_documents: [
          { evidence_type: "ownership", description: "Proof of ownership (deed, Certificate of Occupancy, or registered title) — or authority to let if you manage the property" },
          { evidence_type: "management_authority", description: "Authority to let (required only when you are not the legal owner)" },
          { evidence_type: "address", description: "Proof of this property's address (utility bill, rates notice, or official property record)" },
        ],
        accepted_file_types: ["image/jpeg", "image/png", "application/pdf", "image/webp"],
        max_file_size_bytes: 4 * 1024 * 1024,
      };
    }
    if (roleNames.includes("agent")) {
      requirements.agent = {
        required_documents: [
          { evidence_type: "identity", description: "Government-issued ID" },
        ],
        accepted_file_types: ["image/jpeg", "image/png", "application/pdf", "image/webp"],
        max_file_size_bytes: 4 * 1024 * 1024,
      };
    }
    return ok({ roles: roleNames, requirements });
  });
}
