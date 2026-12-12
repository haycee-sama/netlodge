import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requirePermission, requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["not_submitted", "pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]).optional(),
  entity_type: z.enum(["student", "landlord", "agent", "property"]).optional(),
}).strict();

const createCaseSchema = z.object({
  entity_type: z.enum(["student", "landlord", "agent"]),
}).strict();

/** GET /api/v1/verification/cases — list own verification cases. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf(
      "student.verification.read_own",
      "landlord.verification.read_own",
      "agent.verification.read_own",
    );
    const rl = await enforceRateLimit(`${profileId}:verification:cases:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid verification case filters", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("verification_cases")
      .select("id, entity_type, status, submitted_at, reviewed_at, decision_notes, created_at", { count: "exact" })
      .eq("entity_user_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    if (parsed.data.entity_type) query = query.eq("entity_type", parsed.data.entity_type);
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load verification cases");
    return ok(data ?? [], { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } });
  });
}

/** POST /api/v1/verification/cases — submit a verification case. */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createCaseSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const permissionByEntity = {
      student: "student.verification.submit",
      landlord: "landlord.verification.submit",
      agent: "agent.verification.submit",
    } as const;
    const { profileId } = await requirePermission(permissionByEntity[parsed.data.entity_type]);
    const rl = await enforceRateLimit(`${profileId}:verification:cases:post`, "mutation"); if (rl) return rl;
    const supabase = await createTypedClient();
    if (parsed.data.entity_type === "landlord") {
      const { data: landlordProfile, error: landlordProfileError } = await supabase
        .from("landlord_profiles").select("verification_status").eq("user_id", profileId).maybeSingle();
      if (landlordProfileError) return fail("internal_error", "Could not check landlord identity status");
      if (landlordProfile?.verification_status === "approved") {
        return fail("conflict", "Your identity is already verified. Submit documents separately for each property you own.");
      }
    }
    // Check for existing active case (not approved/rejected/expired) of the same type
    const { data: existing, error: existingError } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("entity_user_id", profileId)
      .eq("entity_type", parsed.data.entity_type)
      .in("status", ["pending", "under_review", "not_submitted", "resubmission_required"])
      .maybeSingle();
    if (existingError) return fail("internal_error", "Could not check existing verification cases");
    if (existing) return fail("conflict", "An active verification case already exists for this category");
    // Insert (RLS: entity_user_id = self_profile_id())
    //
    // Two-step flow: the case is created in `not_submitted` (draft) state.
    // The student uploads documents into the draft, then calls PATCH with
    // {submit_for_review: true} to move it to `pending` and stamp
    // submitted_at. Previously the case was created with status='pending'
    // immediately, which meant an officer could pick it up before all docs
    // were attached, and there was no clear "I'm done uploading" action.
    const { data, error } = await supabase
      .from("verification_cases")
      .insert({
        entity_type: parsed.data.entity_type,
        entity_user_id: profileId,
        status: "not_submitted",
      })
      .select("id, entity_type, status, submitted_at, created_at")
      .single();
    if (error) return fail("internal_error", "Case creation failed");
    // Audit via service-role (trusted — actor derived from session)
    const svc = serviceClient();
    await svc.rpc("log_audit_event", {
      p_action: "verification.case_created",
      p_resource_type: "verification_case",
      p_resource_id: data.id,
      p_severity: "info",
      p_actor_user_id: profileId,
    });
    return created(data);
  });
}
