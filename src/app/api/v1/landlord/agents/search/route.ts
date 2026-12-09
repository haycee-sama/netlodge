/**
 * GET /api/v1/landlord/agents/search?q=email — search for registered agents
 * by email or name. Returns up to 10 matches with their user_id (needed for
 * the POST /api/v1/landlord/agents assignment endpoint).
 *
 * Only returns users who have the 'agent' role assigned and active.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { serviceClient } from "@/lib/api/service-client";
import { z } from "zod";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().trim().min(3).max(100).refine(
    (value) => ![",", "(", ")", "%", "*", String.fromCharCode(92), '"'].some((character) => value.includes(character)),
    "Search contains unsupported characters",
  ),
}).strict();

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.agents.invite");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:search`, "read");
    if (rl) return rl;

    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid agent search", { details: parsed.error.issues });
    const q = parsed.data.q;
    const svc = serviceClient();

    // Search profiles by email or name — use service client because RLS
    // restricts profile reads to the user's own row. The landlord is
    // already authorized via requirePermission("landlord.agents.invite").
    const { data: profiles, error } = await svc
      .from("profiles")
      .select("id, first_name, last_name, email, account_status")
      .eq("account_status", "active")
      .or(`email.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
      .limit(20);

    if (error) return fail("internal_error", "Search failed");
    if (!profiles || profiles.length === 0) return ok([]);

    // Get the agent role ID
    const { data: agentRole, error: roleError } = await svc
      .from("roles")
      .select("id")
      .eq("name", "agent")
      .maybeSingle();
    if (roleError) return fail("internal_error", "Could not resolve agent role");
    if (!agentRole) return ok([]);

    // Filter to users who have the agent role active
    const profileIds = profiles.map(p => p.id);
    const now = new Date().toISOString();
    const { data: agentUsers, error: agentUsersError } = await svc
      .from("user_roles")
      .select("user_id")
      .eq("role_id", agentRole.id)
      .eq("status", "active")
      .lte("assigned_at", now)
      .is("revoked_at", null)
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .in("user_id", profileIds);
    if (agentUsersError) return fail("internal_error", "Could not verify agent accounts");

    const agentUserIds = new Set((agentUsers ?? []).map(u => u.user_id));
    const results = profiles
      .filter(p => agentUserIds.has(p.id))
      .map(p => ({
        user_id: p.id,
        first_name: p.first_name,
        last_name: p.last_name,
        email: p.email,
        name: [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email,
        account_status: p.account_status,
      }))
      .slice(0, 10);

    return ok(results);
  });
}
