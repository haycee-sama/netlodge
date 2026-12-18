/**
 * GET  /api/v1/agent/properties/[id] — assigned property detail.
 * PATCH /api/v1/agent/properties/[id] — update permitted listing info.
 *   PATCH requires agent.properties.update_assigned on this property.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requireActiveAssignment, requireAgentAssignmentPermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import { notifyPropertyOwners } from "@/lib/notifications/notify";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  address: z.string().max(500).optional(),
  house_rules: z.string().max(5000).optional(),
  contact_phone: z.string().max(30).optional(),
}).strict();

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");
    const propertyId = parsedId.data;
    const { profileId } = await requireActiveAssignment(propertyId);
    const rl = await enforceRateLimit(`${profileId}:agent:property:get`, "read"); if (rl) return rl;
    const supabase = await createTypedClient();
    const { data } = await supabase
      .from("properties")
      .select("id, name, description, property_type, status, address, house_rules, contact_phone, published_at, universities(name), cities(name), states(name)")
      .eq("id", propertyId)
      .maybeSingle();
    if (!data) return fail("not_found", "Resource not available");
    return ok(data);
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("invalid_uuid", "Invalid property id");
    const propertyId = parsedId.data;
    const { profileId } = await requireAgentAssignmentPermission(propertyId, "agent.properties.update_assigned");
    const rl = await enforceRateLimit(`${profileId}:agent:property:patch`, "mutation"); if (rl) return rl;
    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Validation failed", { details: parsed.error.issues });
    const supabase = await createTypedClient();
    const { error } = await supabase.from("properties").update(parsed.data).eq("id", propertyId);
    if (error) return fail("internal_error", "Update failed");
    await supabase.rpc("log_audit_event", { p_action: "property.updated", p_resource_type: "property", p_resource_id: propertyId, p_severity: "info" });
    await notifyPropertyOwners(propertyId, "Property listing updated", "An assigned agent has updated your property listing.", `/landlord/properties/${propertyId}`);
    return ok({ updated: true });
  });
}
