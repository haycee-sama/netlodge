/** POST /api/v1/admin/risk/flags/[id]/status — change risk flag status. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermissionAnyOf } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const statusSchema = z.object({
  new_status: z.enum(["investigating", "escalated", "resolved", "dismissed"]),
  reason: z.string().max(2000).optional(),
  assigned_to: z.string().uuid().optional(),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid flag id");
    const { profileId } = await requirePermissionAnyOf("risk.flags.investigate", "risk.flags.resolve");
    const rl = await enforceRateLimit(`${profileId}:risk:flags:status`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = statusSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { error } = await supabase.rpc("change_risk_flag_status", {
      p_flag_id: parsed.data,
      p_new_status: p.data.new_status,
      p_reason: p.data.reason,
      p_assigned_to: p.data.assigned_to,
    });
    if (error) {
      console.error("[risk.flag.status.rpc]", { code: error.code, message: error.message, details: error.details, hint: error.hint });
      const m = error.message || "";
      if (/not authorized to investigate/i.test(m)) return fail("unauthorized", "Not authorized to investigate flags");
      if (/not authorized to escalate/i.test(m)) return fail("unauthorized", "Not authorized to escalate flags");
      if (/not authorized to resolve/i.test(m)) return fail("unauthorized", "Not authorized to resolve flags");
      if (/not authorized to dismiss/i.test(m)) return fail("unauthorized", "Not authorized to dismiss flags");
      if (/not authorized to change/i.test(m)) return fail("unauthorized", "Not authorized on this flag");
      if (/resolution reason required|dismissal reason required/i.test(m)) return fail("validation_failed", "Reason required");
      if (/already in requested status/i.test(m)) return fail("conflict", "Flag already in requested status");
      if (/invalid target/i.test(m)) return fail("validation_failed", "Invalid target status");
      if (/reason too long/i.test(m)) return fail("validation_failed", "Reason too long");
      if (/flag not found/i.test(m)) return fail("not_found", "Risk flag not available");
      return fail("internal_error", "Could not change flag status");
    }
    return ok({ status_changed: true });
  });
}
