import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["pending", "approved", "rejected", "expired", "revoked"]).optional(),
}).strict();

/** GET /api/v1/agent/assignments — list own assignments. */
export function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("agent.assignments.read_own");
    const rl = await enforceRateLimit(`${profileId}:agent:assignments:get`, "read"); if (rl) return rl;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid assignment filters", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const from = (parsed.data.page - 1) * parsed.data.per_page;
    let query = supabase
      .from("property_agent_assignments")
      .select("id, property_id, status, starts_at, expires_at, approved_at, revoked_at, created_at, properties(id, name, property_type, status)", { count: "exact" })
      .eq("agent_user_id", profileId)
      .order("created_at", { ascending: false })
      .range(from, from + parsed.data.per_page - 1);
    if (parsed.data.status) query = query.eq("status", parsed.data.status);
    const { data, count, error } = await query;
    if (error) return fail("internal_error", "Could not load agent assignments");

    const assignmentIds = (data ?? []).map((assignment) => assignment.id);
    const grantsResult = assignmentIds.length
      ? await supabase
          .from("property_agent_assignment_permissions")
          .select("assignment_id, permission_id")
          .in("assignment_id", assignmentIds)
          .is("revoked_at", null)
      : { data: [], error: null };
    if (grantsResult.error) return fail("internal_error", "Could not load delegated permissions");

    const grantRows = (grantsResult.data ?? []) as Array<{
      assignment_id: string;
      permission_id: string;
    }>;
    const permissionIds = [...new Set(grantRows.map((grant) => grant.permission_id))];
    const permissionsResult = permissionIds.length
      ? await supabase.from("permissions").select("id, code").in("id", permissionIds)
      : { data: [], error: null };
    if (permissionsResult.error) return fail("internal_error", "Could not load permission catalogue");

    const permissionRows = (permissionsResult.data ?? []) as Array<{ id: string; code: string }>;
    const codeById = new Map<string, string>(
      permissionRows.map((permission): [string, string] => [permission.id, permission.code]),
    );
    const permissionsByAssignment = new Map<string, string[]>();
    for (const grant of grantRows) {
      const code = codeById.get(grant.permission_id);
      if (!code) continue;
      const current = permissionsByAssignment.get(grant.assignment_id) ?? [];
      current.push(code);
      permissionsByAssignment.set(grant.assignment_id, current);
    }

    return ok(
      (data ?? []).map((a) => ({
        assignment_id: a.id,
        property_id: a.property_id,
        property_name: a.properties?.name ?? null,
        property_type: a.properties?.property_type ?? null,
        property_status: a.properties?.status ?? null,
        status: a.status,
        starts_at: a.starts_at,
        expires_at: a.expires_at,
        approved_at: a.approved_at,
        revoked_at: a.revoked_at,
        created_at: a.created_at,
        delegated_permissions: permissionsByAssignment.get(a.id) ?? [],
      })),
      { pagination: { page: parsed.data.page, perPage: parsed.data.per_page, total: count ?? 0 } },
    );
  });
}
