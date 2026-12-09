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
    const { data: ownerships, error: ownershipError } = await supabase
      .from("property_ownerships").select("property_id").eq("landlord_user_id", profileId);
    if (ownershipError) return fail("internal_error", "Could not load owned properties");
    const propIds = (ownerships ?? []).map(o => o.property_id);
    if (propIds.length === 0) return ok([]);

    // Get agent assignments for owned properties
    const svc = serviceClient();
    const { data, error } = await svc
      .from("property_agent_assignments")
      .select(`id, property_id, agent_user_id, scope, status, starts_at, expires_at, created_at,
        properties(name, slug),
        agent_profile:profiles!property_agent_assignments_agent_user_id_fkey(first_name, last_name, email)`)
      .in("property_id", propIds)
      .order("created_at", { ascending: false });
    if (error) return fail("internal_error", "Could not load agent assignments");
    return ok(data ?? []);
  });
}

const assignmentDateSchema = z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Expected a valid YYYY-MM-DD date");

const assignSchema = z.object({
  property_id: uuidSchema,
  agent_user_id: uuidSchema,
  scope: z.enum(["listing_agent", "property_manager", "full_authorized_manager"]).default("listing_agent"),
  starts_at: assignmentDateSchema.optional(),
  expires_at: assignmentDateSchema.optional(),
}).strict().superRefine((value, ctx) => {
  const startsAt = value.starts_at ?? new Date().toISOString().slice(0, 10);
  if (value.expires_at && value.expires_at <= startsAt) {
    ctx.addIssue({ code: "custom", path: ["expires_at"], message: "Expiry date must be after the start date" });
  }
});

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
    const { data: owns, error: ownershipCheckError } = await supabase.rpc("owns_property", { p_user: profileId, p_property_id: p.data.property_id });
    if (ownershipCheckError) return fail("internal_error", "Could not verify property ownership");
    if (!owns) return fail("not_found", "Property not available");

    // Check for existing active assignment
    const svc = serviceClient();
    const { data: existing, error: existingError } = await svc
      .from("property_agent_assignments")
      .select("id, status")
      .eq("property_id", p.data.property_id)
      .eq("agent_user_id", p.data.agent_user_id)
      .in("status", ["pending", "approved"])
      .limit(1)
      .maybeSingle();
    if (existingError) return fail("internal_error", "Could not check existing agent assignment");
    if (existing) return fail("conflict", "Agent already assigned to this property");

    // Create assignment (status=pending — landlord must approve)
    const { data: assignment, error } = await svc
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
