import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]).optional(),
  entity_type: z.enum(["student", "landlord", "agent", "property"]).optional(),
}).strict();

/** GET /api/v1/admin/verification/cases — review queue. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "verification.students.read",
      "verification.landlords.read",
      "verification.agents.read",
      "verification.properties.read",
    );
    const rl = await enforceRateLimit(`${profileId}:admin:verif:cases:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid verification queue filters", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, entity_property_id, status, submitted_at, reviewed_at, created_at", { count: "exact" })
      .neq("status", "not_submitted")
      .order("submitted_at", { ascending: true })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    if (parsed.data.entity_type) query = query.eq("entity_type", parsed.data.entity_type);
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load verification queue");
    // Fetch applicant profiles separately (avoids the ambiguous FK embed)
    const userIds = [...new Set((data ?? []).map((c) => c.entity_user_id).filter(Boolean) as string[])];
    const propertyIds = [...new Set((data ?? []).map((c) => c.entity_property_id).filter(Boolean) as string[])];
    const svc = serviceClient();
    const profileMap: Record<string, { email: string; name: string }> = {};
    if (userIds.length > 0) {
      // The case list is already restricted by caller RLS. Use the
      // service client only for these exact visible applicant IDs because
      // profile RLS intentionally prevents officers from browsing profiles.
      const { data: profiles, error: profileError } = await svc
        .from("profiles")
        .select("id, email, first_name, last_name")
        .in("id", userIds);
      if (profileError) return fail("internal_error", "Could not load verification applicants");
      for (const p of profiles ?? []) {
        profileMap[p.id] = { email: p.email, name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() };
      }
    }
    const propertyMap: Record<string, { name: string; address: string | null }> = {};
    if (propertyIds.length > 0) {
      const { data: properties, error: propertyError } = await svc
        .from("properties")
        .select("id, name, address")
        .in("id", propertyIds);
      if (propertyError) return fail("internal_error", "Could not load verification properties");
      for (const property of properties ?? []) {
        propertyMap[property.id] = { name: property.name, address: property.address };
      }
    }
    return ok(
      (data ?? []).map((c) => ({
        id: c.id, entity_type: c.entity_type, status: c.status,
        submitted_at: c.submitted_at, reviewed_at: c.reviewed_at, created_at: c.created_at,
        applicant: c.entity_user_id ? profileMap[c.entity_user_id] ?? null : null,
        property: c.entity_property_id ? propertyMap[c.entity_property_id] ?? null : null,
      })),
      { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } },
    );
  });
}
