/** GET /api/v1/admin/risk/flags/[id] — risk flag detail with notes + history. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsed = uuidSchema.safeParse(id);
    if (!parsed.success) return fail("invalid_uuid", "Invalid flag id");
    const { profileId } = await requirePermission("risk.flags.read");
    const rl = await enforceRateLimit(`${profileId}:risk:flags:detail`, "read"); if (rl) return rl;

    const supabase = await createTypedClient();
    const { data: flag, error } = await supabase
      .from("risk_flags")
      .select(`*`)
      .eq("id", parsed.data)
      .maybeSingle();
    if (error || !flag) return fail("not_found", "Risk flag not available");

    const { data: notes } = await supabase
      .from("risk_notes")
      .select(`id, author_id, body, visibility, created_at`)
      .eq("flag_id", parsed.data)
      .order("created_at", { ascending: true });

    const { data: history } = await supabase
      .from("risk_status_history")
      .select(`id, from_status, to_status, changed_by, reason, created_at`)
      .eq("flag_id", parsed.data)
      .order("created_at", { ascending: true });

    const svc = serviceClient();
    const { data: auditRows } = await svc
      .from("audit_logs")
      .select(`actor_user_id, new_value, created_at, severity`)
      .eq("resource_type", "risk_flag")
      .eq("resource_id", parsed.data)
      .order("created_at", { ascending: false });

    return ok({
      flag,
      notes: notes ?? [],
      status_history: history ?? [],
      audit_history: auditRows ?? [],
    });
  });
}
