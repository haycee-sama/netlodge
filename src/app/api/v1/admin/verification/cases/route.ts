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
  status: z.enum(["all", "pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]).optional(),
  entity_type: z.enum(["all", "student", "landlord", "agent", "property"]).optional(),
  q: z.string().trim().min(2).max(120).optional(),
  date_from: z.string().date().optional(),
  date_to: z.string().date().optional(),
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
    if (parsed.data.date_from && parsed.data.date_to && parsed.data.date_from > parsed.data.date_to) {
      return fail("validation_failed", "Start date must be on or before end date");
    }
    const supabase = await createTypedClient();
    const svc = serviceClient();
    let matchingUserIds: string[] | null = null;
    let matchingPropertyIds: string[] | null = null;
    if (parsed.data.q) {
      const term = parsed.data.q.replace(/[,%()]/g, " ").trim();
      if (!term) return ok([], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: 0 } });
      const nameParts = term.split(/\s+/).filter(Boolean);
      const [emailResult, nameResult, propertyResult, fullNameResult] = await Promise.all([
        svc.from("profiles").select("id").ilike("email", "%"+term+"%").limit(500),
        nameParts.length === 1
          ? svc.from("profiles").select("id").or("first_name.ilike.%"+term+"%,last_name.ilike.%"+term+"%").limit(500)
          : Promise.resolve({ data: [], error: null }),
        svc.from("properties").select("id").ilike("name", "%"+term+"%").limit(500),
        nameParts.length > 1
          ? svc.from("profiles").select("id").ilike("first_name", "%"+nameParts[0]+"%").ilike("last_name", "%"+nameParts.slice(1).join(" ")+"%").limit(500)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (emailResult.error || nameResult.error || propertyResult.error || fullNameResult.error) return fail("internal_error", "Could not search verification applicants");
      matchingUserIds = [...new Set([...(emailResult.data ?? []), ...(nameResult.data ?? []), ...(fullNameResult.data ?? [])].map((item) => item.id))];
      matchingPropertyIds = (propertyResult.data ?? []).map((item) => item.id);
      if (matchingUserIds.length === 0 && matchingPropertyIds.length === 0) {
        return ok([], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: 0 } });
      }
    }
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("verification_cases")
      .select("id, entity_type, entity_user_id, entity_property_id, status, submitted_at, reviewed_at, created_at", { count: "exact" })
      .neq("status", "not_submitted")
      .order("submitted_at", { ascending: true })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.status && parsed.data.status !== "all") query = query.eq("status", parsed.data.status);
    if (parsed.data.entity_type && parsed.data.entity_type !== "all") query = query.eq("entity_type", parsed.data.entity_type);
    if (parsed.data.date_from) query = query.gte("submitted_at", parsed.data.date_from + "T00:00:00.000Z");
    if (parsed.data.date_to) {
      const end = new Date(parsed.data.date_to + "T00:00:00.000Z");
      end.setUTCDate(end.getUTCDate() + 1);
      query = query.lt("submitted_at", end.toISOString());
    }
    if (matchingUserIds && matchingPropertyIds) {
      const clauses = [
        matchingUserIds.length ? "entity_user_id.in.(" + matchingUserIds.join(",") + ")" : null,
        matchingPropertyIds.length ? "entity_property_id.in.(" + matchingPropertyIds.join(",") + ")" : null,
      ].filter(Boolean);
      query = query.or(clauses.join(","));
    }
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load verification queue");
    // Fetch applicant profiles separately (avoids the ambiguous FK embed)
    const userIds = [...new Set((data ?? []).map((c) => c.entity_user_id).filter(Boolean) as string[])];
    const propertyIds = [...new Set((data ?? []).map((c) => c.entity_property_id).filter(Boolean) as string[])];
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
    const caseIds = (data ?? []).map((c) => c.id);
    const assignmentMap: Record<string, { reviewer_id: string; assigned_at: string; reviewer: { email: string; name: string } | null }> = {};
    if (caseIds.length > 0) {
      // Read assignments through the caller's session. The table's RLS policy
      // exposes only assignments for cases the reviewer is allowed to read;
      // using the service client here bypasses that row-level boundary
      // unnecessarily and makes this lookup depend on elevated credentials.
      const { data: assignments, error: assignmentError } = await supabase
        .from("verification_case_assignments")
        .select("verification_case_id, reviewer_id, assigned_at")
        .in("verification_case_id", caseIds);
      if (assignmentError) return fail("internal_error", "Could not load reviewer ownership");
      const reviewerIds = [...new Set((assignments ?? []).map((item) => item.reviewer_id))];
      const reviewerMap: Record<string, { email: string; name: string }> = {};
      if (reviewerIds.length > 0) {
        const { data: reviewers, error: reviewerError } = await svc
          .from("profiles")
          .select("id, email, first_name, last_name")
          .in("id", reviewerIds);
        if (reviewerError) return fail("internal_error", "Could not load assigned reviewer details");
        for (const reviewer of reviewers ?? []) reviewerMap[reviewer.id] = {
          email: reviewer.email,
          name: `${reviewer.first_name ?? ""} ${reviewer.last_name ?? ""}`.trim(),
        };
      }
      for (const assignment of assignments ?? []) assignmentMap[assignment.verification_case_id] = {
        reviewer_id: assignment.reviewer_id,
        assigned_at: assignment.assigned_at,
        reviewer: reviewerMap[assignment.reviewer_id] ?? null,
      };
    }
    return ok(
      (data ?? []).map((c) => ({
        id: c.id, entity_type: c.entity_type, status: c.status,
        submitted_at: c.submitted_at, reviewed_at: c.reviewed_at, created_at: c.created_at,
        applicant: c.entity_user_id ? profileMap[c.entity_user_id] ?? null : null,
        property: c.entity_property_id ? propertyMap[c.entity_property_id] ?? null : null,
        assignment: assignmentMap[c.id] ?? null,
      })),
      { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } },
    );
  });
}
