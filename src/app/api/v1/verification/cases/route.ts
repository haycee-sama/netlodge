import { enforceRateLimit } from "@/lib/api/rate-limit";
import { paginationQuerySchema } from "@/lib/api/validation";
import { withErrorHandling, ok, created, fail } from "@/lib/api/response";
import { requireAccountActive } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = paginationQuerySchema.extend({
  status: z.enum(["not_submitted", "pending", "under_review", "approved", "rejected", "resubmission_required", "expired"]).optional(),
  entity_type: z.enum(["student", "landlord", "agent", "property"]).optional(),
}).strict();

const createCaseSchema = z.object({
  entity_type: z.enum(["student", "landlord", "agent"]),
}).strict();

/** GET /api/v1/verification/cases — list own verification cases. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:cases:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    // M-S7: an invalid query must be rejected (400), not silently reported as
    // an empty success.
    if (!parsed.success) return fail("validation_failed", "Invalid query parameters", { details: parsed.error.flatten().fieldErrors });

    // L-1: honor the legacy per_page alias when present.
    const page = parsed.data.page;
    const perPage = parsed.data.per_page ?? parsed.data.perPage;
    const supabase = await createTypedClient();
    const from = (page - 1) * perPage;
    let query = supabase
      .from("verification_cases")
      .select("id, entity_type, status, submitted_at, reviewed_at, decision_notes, created_at", { count: "exact" })
      .eq("entity_user_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, from + perPage - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    if (parsed.data.entity_type) query = query.eq("entity_type", parsed.data.entity_type);
    const { data, count, error } = await query;
    // M-S3-class: a DB error on the case list must NOT be reported as empty.
    if (error) {
      console.error("[verification/cases] list query failed", { code: error.code, message: error.message, profileId });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? [], { pagination: { page: page, perPage: perPage, total: count ?? 0 } });
  });
}

/** POST /api/v1/verification/cases — submit a verification case. */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAccountActive();
    const rl = await enforceRateLimit(`${profileId}:verification:cases:post`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = createCaseSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    // Check for existing active case (not approved/rejected/expired) of the same type
    const { data: existing } = await supabase
      .from("verification_cases")
      .select("id, status")
      .eq("entity_user_id", profileId)
      .eq("entity_type", parsed.data.entity_type)
      .in("status", ["pending", "under_review", "not_submitted", "resubmission_required"])
      .maybeSingle();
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
    // M-A1: the audit event is a REQUIRED outcome of case creation, not a
    // best-effort side effect (same defect class GAP-F3 fixed in
    // approve/reject/request-correction). Previously this call discarded the
    // RPC result, so a failed audit write was silently lost while the endpoint
    // returned 201. The case row is already durable at this point; we do NOT
    // repeat the (non-idempotent) insert — we surface the audit failure loudly
    // with a stable code so the defect is observable and the missing trail can
    // be reconciled. No raw RPC message is leaked.
    const { error: auditErr } = await svc.rpc("log_audit_event", {
      p_action: "verification.case_created",
      p_resource_type: "verification_case",
      p_resource_id: data.id,
      p_severity: "info",
      p_actor_user_id: profileId,
    });
    if (auditErr) {
      console.error("[verification/cases POST] audit write failed", { code: auditErr.code, message: auditErr.message, caseId: data.id, profileId });
      return fail("internal_error", "Case created but the audit event could not be recorded; the case has not been reported as created");
    }
    return created(data);
  });
}
