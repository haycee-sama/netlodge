/** POST /api/v1/admin/risk/flags/[id]/notes — add investigation note. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

const noteSchema = z.object({
  body: z.string().min(1).max(5000),
  visibility: z.enum(["public", "internal"]).default("public"),
}).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid flag id");
    const { profileId } = await requirePermission("risk.flags.notes.create");
    const rl = await enforceRateLimit(`${profileId}:risk:flags:note`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = noteSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("add_risk_note", {
      p_flag_id: parsed.data,
      p_body: p.data.body,
      p_visibility: p.data.visibility,
    });
    if (error) {
      console.error("[risk.flag.note.rpc]", { code: error.code, message: error.message, details: error.details, hint: error.hint });
      const m = error.message || "";
      if (/not authorized to add internal/i.test(m)) return fail("unauthorized", "Not authorized to add internal notes");
      if (/not authorized/i.test(m)) return fail("unauthorized", "Not authorized to add notes to this flag");
      if (/flag not found/i.test(m)) return fail("not_found", "Risk flag not available");
      if (/note body required|too long/i.test(m)) return fail("validation_failed", m);
      return fail("internal_error", "Could not add note");
    }
    return ok({ note_id: data });
  });
}
