import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireRole } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const bodySchema = z.object({
  status: z.enum(["acknowledged","investigating","resolved","closed","rejected"]),
  message: z.string().trim().min(1).max(4000),
  visibility: z.enum(["tenant_visible","internal"]).default("tenant_visible"),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid complaint id");
    const { profileId } = await requireRole("landlord");
    const rl = await enforceRateLimit(profileId + ":landlord:complaints:transition", "mutation");
    if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = (await createTypedClient()) as unknown as SupabaseClient;
    const { error } = await supabase.rpc("transition_tenant_complaint", {
      p_complaint_id: parsedId.data, p_to_status: parsed.data.status,
      p_message: parsed.data.message, p_visibility: parsed.data.visibility,
    });
    if (error) {
      if (error.code === "42501") return fail("unauthorized", "Complaint operation is not authorized for this property");
      if (error.code === "P0002") return fail("not_found", "Complaint not found");
      if (error.code === "23514" || error.code === "22023") return fail("conflict", error.message);
      return fail("internal_error", "Could not update complaint");
    }
    return ok({ id: parsedId.data, status: parsed.data.status });
  });
}
