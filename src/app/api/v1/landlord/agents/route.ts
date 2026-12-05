/** GET /api/v1/landlord/agents — list agent assignments for owned properties. POST — invite/assign agent. */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";

export const dynamic = "force-dynamic";

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.agents.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:list`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    // Get owned property IDs
    const { data: ownerships, error: ownErr } = await supabase
      .from("property_ownerships").select("property_id").eq("landlord_user_id", profileId);
    if (ownErr) {
      console.error("[landlord/agents] ownership lookup query failed", { code: ownErr.code, message: ownErr.message });
      return fail("internal_error", "Lookup failed");
    }
    const propIds = (ownerships ?? []).map(o => o.property_id);
    if (propIds.length === 0) return ok([]);

    // Get agent assignments for owned properties.
    // API-1C Batch 2: service-role REQUIRED here — the select joins
    // profiles (the agent's profile) cross-tenant, and profiles_select_self_or_admin
    // RLS would block the agent's profile columns on the typed client. The
    // property_agent_assignments rows themselves are RLS-scoped, but the
    // agent_profile join is the legitimate cross-tenant read.
    const svc = serviceClient();
    const { data, error } = await svc
      .from("property_agent_assignments")
      .select(`id, property_id, agent_user_id, scope, status, starts_at, expires_at, created_at,
        properties(name, slug),
        agent_profile:profiles!property_agent_assignments_agent_user_id_fkey(first_name, last_name, email)`)
      .in("property_id", propIds)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("[landlord/agents] list query failed", { code: error.code, message: error.message });
      return fail("internal_error", "Lookup failed");
    }
    return ok(data ?? []);
  });
}

const assignSchema = z.object({
  property_id: uuidSchema,
  agent_user_id: uuidSchema,
  scope: z.enum(["listing_agent", "property_manager", "full_authorized_manager"]).default("listing_agent"),
  starts_at: z.string().optional(),
  expires_at: z.string().optional(),
}).strict();

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("landlord.agents.invite");
    const rl = await enforceRateLimit(`${profileId}:landlord:agents:assign`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const p = assignSchema.safeParse(body);
    if (!p.success) return fail("validation_failed", "Validation failed", { details: p.error.issues });

    const supabase = await createTypedClient();
    // Verify the landlord owns this property
    const { data: owns } = await supabase.rpc("owns_property", { p_user: profileId, p_property_id: p.data.property_id });
    if (!owns) return fail("not_found", "Property not available");

    // Check for existing active assignment via the typed client (the
    // assignments_select_landlord_or_agent RLS policy scopes to
    // landlord_user_id = self_profile_id()).
    const { data: existing } = await supabase
      .from("property_agent_assignments")
      .select("id, status")
      .eq("property_id", p.data.property_id)
      .eq("agent_user_id", p.data.agent_user_id)
      .eq("status", "approved")
      .maybeSingle();
    if (existing) return fail("conflict", "Agent already assigned to this property");

    // T3 / FZ-12: create the assignment via the TYPED client, not
    // service_role. The assignments_insert_landlord RLS policy enforces
    // landlord_user_id = self_profile_id() AND owns_property(...) AND
    // has_permission('landlord.agents.invite') at the DB level — so RLS is
    // the authoritative boundary, not the app layer. (Previously this used
    // serviceClient(), bypassing RLS for the INSERT.)
    const { data: assignment, error } = await supabase
      .from("property_agent_assignments")
      .insert({
        property_id: p.data.property_id,
        landlord_user_id: profileId,
        agent_user_id: p.data.agent_user_id,
        scope: p.data.scope,
        status: "pending",
        starts_at: p.data.starts_at ?? new Date().toISOString().slice(0, 10),
        expires_at: p.data.expires_at ?? null,
      })
      .select("id")
      .single();
    if (error) return fail("internal_error", "Could not create assignment");
    return ok({ assignment_id: assignment.id });
  });
}
