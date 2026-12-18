import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireAuth } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const schema = z.object({
  case_ids: z.array(uuidSchema).min(1).max(50),
  reviewer_id: uuidSchema.nullable(),
  note: z.string().trim().max(500).optional(),
}).strict().superRefine((value, context) => {
  if (new Set(value.case_ids).size !== value.case_ids.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Duplicate case IDs are not allowed", path: ["case_ids"] });
  }
});

/** POST /api/v1/admin/verification/cases/bulk-assign */
export function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requireAuth();
    const limited = await enforceRateLimit(`${profileId}:admin:verification:bulk-assign`, "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = schema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Invalid assignment request", { details: parsed.error.issues });

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("assign_verification_cases", {
      p_case_ids: parsed.data.case_ids,
      p_reviewer_id: parsed.data.reviewer_id,
      p_note: parsed.data.note ?? null,
    });
    if (error) {
      if (error.code === "42501") return fail("missing_permission", "The selected reviewer is not eligible or you cannot assign these cases");
      if (error.code === "P0002") return fail("not_found", "One or more selected cases are unavailable");
      if (error.code === "55006") return fail("conflict", "Only pending or in-review cases can be assigned");
      if (error.code === "22023") return fail("validation_failed", error.message);
      return fail("internal_error", "Could not update case assignments");
    }
    return ok({ updated: true, changed: data ?? 0, selected: parsed.data.case_ids.length });
  });
}
