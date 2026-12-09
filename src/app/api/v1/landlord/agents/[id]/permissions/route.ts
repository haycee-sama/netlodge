/**
 * GET /api/v1/landlord/agents/[id]/permissions — read delegated capabilities.
 * PUT /api/v1/landlord/agents/[id]/permissions — atomically replace capabilities.
 *
 * [id] is a property_agent_assignments.id, not a profile/user id.
 */
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";
import { uuidSchema } from "@/lib/api/validation";
import { z } from "zod";
import type { Database, Json } from "@/lib/supabase/database.types";

export const dynamic = "force-dynamic";

type AuditRpcResult = {
  data: string | null;
  error: { message: string } | null;
};

type AuditRpcClient = {
  rpc: (
    name: "log_audit_event",
    args: {
      p_action: "permission.granted" | "permission.revoked";
      p_actor_user_id: string;
      p_resource_type: string;
      p_resource_id: string;
      p_severity: Database["public"]["Enums"]["audit_severity"];
      p_metadata: Json;
    },
  ) => PromiseLike<AuditRpcResult>;
};

const DELEGATABLE_PERMISSIONS = [
  "agent.properties.update_assigned",
  "agent.properties.media.manage_assigned",
  "agent.units.manage_assigned",
  "agent.maintenance.read_assigned",
  "agent.maintenance.create_assigned",
  "agent.maintenance.assign_assigned",
  "agent.maintenance.update_assigned",
  "agent.inspections.read_assigned",
  "agent.inspections.schedule_assigned",
  "agent.inspections.perform_assigned",
  "agent.inspections.verify_assigned",
  "agent.tenants.read_assigned",
  "agent.tenants.coordinate_assigned",
  "agent.tenants.complaints.manage_assigned",
  "agent.bookings.coordinate_assigned",
  "agent.team.read_assigned",
  "agent.team.assign_tasks_assigned",
  "agent.operations.reports.read_assigned",
] as const;

const permissionSchema = z.enum(DELEGATABLE_PERMISSIONS);
const updateSchema = z.object({
  permissions: z.array(permissionSchema).max(DELEGATABLE_PERMISSIONS.length).refine(
    (codes) => new Set(codes).size === codes.length,
    "Duplicate permissions are not allowed",
  ),
}).strict();

async function getOwnedActiveAssignment(
  assignmentId: string,
  profileId: string,
) {
  const supabase = await createTypedClient();
  const { data, error } = await supabase
    .from("property_agent_assignments")
    .select("id, property_id, status, starts_at, expires_at")
    .eq("id", assignmentId)
    .eq("landlord_user_id", profileId)
    .maybeSingle();

  if (error) throw new Error("Could not verify agent assignment");
  if (!data) return null;

  // A historical assignment must not remain manageable by a former owner
  // after the property's ownership has changed.
  const { data: stillOwnsProperty, error: ownershipError } = await supabase.rpc("owns_property", {
    p_user: profileId,
    p_property_id: data.property_id,
  });
  if (ownershipError) throw new Error("Could not verify current property ownership");
  if (!stillOwnsProperty) return null;

  const today = new Date().toISOString().slice(0, 10);
  if (
    data.status !== "approved" ||
    data.starts_at > today ||
    (data.expires_at !== null && data.expires_at < today)
  ) return null;

  return data;
}

async function readActivePermissionCodes(assignmentId: string) {
  const supabase = await createTypedClient();
  const { data: grants, error } = await supabase
    .from("property_agent_assignment_permissions")
    .select("permission_id")
    .eq("assignment_id", assignmentId)
    .is("revoked_at", null);

  if (error) throw new Error("Could not load delegated permissions");
  const ids = (grants ?? []).map((grant) => grant.permission_id);
  if (ids.length === 0) return [];

  const { data: permissions, error: permissionsError } = await supabase
    .from("permissions")
    .select("code")
    .in("id", ids);

  if (permissionsError) throw new Error("Could not load delegated permission catalogue");
  return (permissions ?? []).map((permission) => permission.code);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("validation_failed", "Invalid assignment ID");
    const assignmentId = parsedId.data;
    const { profileId } = await requirePermission("landlord.agents.read_assigned");
    const rl = await enforceRateLimit(`${profileId}:landlord:agent-permissions:get`, "read");
    if (rl) return rl;

    const assignment = await getOwnedActiveAssignment(assignmentId, profileId);
    if (!assignment) return fail("not_found", "Agent assignment not available");

    const permissions = await readActivePermissionCodes(assignmentId);
    return ok({ assignment_id: assignmentId, permissions });
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withErrorHandling(async () => {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) return fail("validation_failed", "Invalid assignment ID");
    const assignmentId = parsedId.data;
    const { profileId } = await requirePermission("landlord.agents.authorize");
    const rl = await enforceRateLimit(`${profileId}:landlord:agent-permissions:update`, "mutation");
    if (rl) return rl;

    const body = await request.json().catch(() => null);
    if (!body) return fail("invalid_request", "Invalid JSON body");
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return fail("validation_failed", "Invalid delegated permissions", {
        details: parsed.error.issues,
      });
    }

    const assignment = await getOwnedActiveAssignment(assignmentId, profileId);
    if (!assignment) return fail("not_found", "Agent assignment not available");

    const previous = await readActivePermissionCodes(assignmentId);
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("replace_agent_assignment_permissions", {
      p_assignment_id: assignmentId,
      p_permission_codes: [...parsed.data.permissions],
    });

    if (error) {
      if (error.code === "42501") return fail("unauthorized", "You cannot delegate permissions for this assignment");
      if (error.code === "22023") return fail("validation_failed", "One or more permissions cannot be delegated");
      console.error("Agent delegated-permission update failed", {
        assignmentId,
        code: error.code,
      });
      return fail("internal_error", "Could not update delegated permissions");
    }

    const next = (data ?? []).map((row) => row.permission_code);
    const added = next.filter((code) => !previous.includes(code));
    const removed = previous.filter((code) => !next.includes(code));

    // Keep the immutable grant/revocation rows as the source of truth. Also
    // write the platform audit event through the service client, because the
    // public audit RPC intentionally disallows user-originated permission events.
    if (added.length || removed.length) {
      const audit = serviceClient() as unknown as AuditRpcClient;
      const events: Array<PromiseLike<AuditRpcResult>> = [];
      if (added.length) {
        events.push(audit.rpc("log_audit_event", {
          p_action: "permission.granted",
          p_actor_user_id: profileId,
          p_resource_type: "property_agent_assignment",
          p_resource_id: assignmentId,
          p_severity: "info",
          p_metadata: { property_id: assignment.property_id, permission_codes: added },
        }));
      }
      if (removed.length) {
        events.push(audit.rpc("log_audit_event", {
          p_action: "permission.revoked",
          p_actor_user_id: profileId,
          p_resource_type: "property_agent_assignment",
          p_resource_id: assignmentId,
          p_severity: "warning",
          p_metadata: { property_id: assignment.property_id, permission_codes: removed },
        }));
      }
      const auditResults = await Promise.all(events);
      if (auditResults.some((result) => result.error)) {
        console.error("Agent delegated-permission audit event failed", {
          assignmentId,
          errors: auditResults.filter((result) => result.error).map((result) => result.error?.message),
        });
      }
    }

    return ok({ assignment_id: assignmentId, permissions: next });
  });
}
