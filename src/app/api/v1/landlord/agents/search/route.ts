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
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { sanitizePostgrestIlike } from "@/lib/api/validation";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.agents.invite");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:search`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.trim();
    if (!q || q.length < 3) return fail("invalid_request", "Query must be at least 3 characters");

    const supabase = await createTypedClient();
    const svc = serviceClient();

    // Search profiles by email or name — use service client because RLS
    // restricts profile reads to the user's own row. The landlord is
    // already authorized via requirePermission("landlord.agents.invite").
    const { data: profiles, error } = await svc
      .from("profiles")
      .select("id, first_name, last_name, email, account_status")
      .or(`email.ilike.%${sanitizePostgrestIlike(q)}%,first_name.ilike.%${sanitizePostgrestIlike(q)}%,last_name.ilike.%${sanitizePostgrestIlike(q)}%`)
      .limit(20);

    if (error) return fail("internal_error", "Search failed");
    if (!profiles || profiles.length === 0) return ok([]);

    // Get the agent role ID
    const { data: agentRole } = await svc
      .from("roles")
      .select("id")
      .eq("name", "agent")
      .maybeSingle();
    if (!agentRole) return ok([]);

    // Filter to users who have the agent role active
    const profileIds = profiles.map(p => p.id);
    const { data: agentUsers } = await svc
      .from("user_roles")
      .select("user_id")
      .eq("role_id", agentRole.id)
      .eq("status", "active")
      .in("user_id", profileIds);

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
