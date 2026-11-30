import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["not_submitted", "pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]).optional(),
  entity_type: z.enum(["student", "landlord", "agent", "property"]).optional(),
}).strict();

/** GET /api/v1/admin/verification/cases — review queue. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("verification.students.read");
    const rl = await enforceRateLimit(`${profileId}:admin:verif:cases:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S7: an invalid query must be rejected (400), not silently reported as
    // an empty success (which would hide the validation error from the caller).
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, status, submitted_at, reviewed_at, created_at", { count: "exact" })
      .order("submitted_at", { ascending: true })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    if (parsed.data.entity_type) query = query.eq("entity_type", parsed.data.entity_type);
    const { data, count, error } = await query;
    // M-S3-class: a DB error on the review queue must NOT be reported as empty.
    if (error) {
      console.error("[admin/verification/cases] queue query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    // Fetch applicant profiles separately (avoids the ambiguous FK embed)
    const userIds = (data ?? []).map((c) => c.entity_user_id).filter(Boolean) as string[];
    let profileMap: Record<string, { email: string; name: string }> = {};
    if (userIds.length > 0) {
      const { data: profiles, error: profErr } = await supabase
        .from("profiles")
        .select("id, email, first_name, last_name")
        .in("id", userIds);
      if (profErr) {
        console.error("[admin/verification/cases] profiles query failed", { code: profErr.code, message: profErr.message, profileId });
        return fail("internal_error", "Lookup failed");
      }
      for (const p of profiles ?? []) {
        profileMap[p.id] = { email: p.email, name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() };
      }
    }
    return ok(
      (data ?? []).map((c) => ({
        id: c.id, entity_type: c.entity_type, status: c.status,
        submitted_at: c.submitted_at, reviewed_at: c.reviewed_at, created_at: c.created_at,
        applicant: c.entity_user_id ? profileMap[c.entity_user_id] ?? null : null,
      })),
      { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } },
    );
  });
}
