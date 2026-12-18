/**
 * Root-only governance endpoint.
 * Exposes only active root-admin assignments and exact-email assignment.
 * It deliberately does not provide a user directory or general role catalogue.
 */
import { z } from "zod";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { requirePermission, requirePermissionAnyOf, requireMfa } from "@/lib/auth/authorization";
import { createTypedClient } from "@/lib/supabase/typed-server";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

const assignSchema = z.object({
  email: z.string().trim().email().max(254),
  reason: z.string().trim().min(1).max(1000),
}).strict();
const revokeSchema = z.object({
  user_id: z.string().uuid(),
  reason: z.string().trim().min(1).max(1000),
}).strict();

async function rootRoleId() {
  const svc = serviceClient();
  const { data, error } = await svc.from("roles").select("id").eq("name", "root_admin").maybeSingle();
  if (error || !data?.id) return null;
  return data.id as string;
}

export function GET() {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermissionAnyOf("admin.roles.assign_root", "admin.roles.revoke_root");
    const limited = await enforceRateLimit(`${profileId}:admin:root-governance:read`, "read");
    if (limited) return limited;

    const roleId = await rootRoleId();
    if (!roleId) return fail("internal_error", "Root governance is unavailable.");
    const svc = serviceClient();
    const { data: assignments, error } = await svc.from("user_roles")
      .select("id,user_id,assigned_at,expires_at")
      .eq("role_id", roleId).eq("status", "active")
      .order("assigned_at", { ascending: true });
    if (error) return fail("internal_error", "Could not load root-admin assignments.");

    const userIds = [...new Set((assignments ?? []).map(row => row.user_id))];
    const { data: profiles, error: profileError } = userIds.length
      ? await svc.from("profiles").select("id,email,account_status").in("id", userIds)
      : { data: [], error: null };
    if (profileError) return fail("internal_error", "Could not load root-admin account details.");
    type RootProfile = { id: string; email: string | null; account_status: string | null };
    const profileRows = (profiles ?? []) as unknown as RootProfile[];
    const profileMap = new Map<string, RootProfile>(profileRows.map((row): [string, RootProfile] => [row.id, row]));
    return ok({
      root_admins: (assignments ?? []).map(row => {
        const profile = profileMap.get(row.user_id);
        return {
          assignment_id: row.id,
          user_id: row.user_id,
          email: profile?.email ?? null,
          account_status: profile?.account_status ?? "unknown",
          assigned_at: row.assigned_at,
          expires_at: row.expires_at,
        };
      }),
    });
  });
}

export async function POST(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.roles.assign_root");
    const limited = await enforceRateLimit(`${profileId}:admin:root-governance:assign`, "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    const parsed = assignSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Provide an exact email address and a reason.", { details: parsed.error.issues });

    // Root assignment is break-glass access: require MFA on the acting session.
    await requireMfa();
    const svc = serviceClient();
    const email = parsed.data.email.toLowerCase();
    const { data: target, error: targetError } = await svc.from("profiles")
      .select("id,account_status").eq("email", email).maybeSingle();
    if (targetError) return fail("internal_error", "Could not resolve the exact target account.");
    if (!target) return fail("not_found", "No account matches that exact email address.");
    if (target.account_status !== "active") return fail("conflict", "Only active accounts can receive root-admin access.");

    const ctx = await import("@/lib/api/request-context").then(m => m.getRequestContext(request));
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("assign_role", {
      p_target_user: target.id,
      p_role_name: "root_admin",
      p_reason: parsed.data.reason,
      p_user_agent: ctx.user_agent,
      p_correlation_id: ctx.correlation_id,
    });
    if (error) {
      const message = error.message || "";
      if (/cannot assign a role to yourself/i.test(message)) return fail("unauthorized", "Self-assignment is forbidden.");
      if (/duplicate active assignment/i.test(message)) return fail("conflict", "This account already has active root-admin access.");
      if (/must have verified mfa/i.test(message)) return fail("conflict", "The target account must enrol and verify MFA before root access can be assigned.");
      if (/missing permission/i.test(message)) return fail("missing_permission", "Root assignment is not authorized.");
      if (/target account not active/i.test(message)) return fail("conflict", "Only active accounts can receive root-admin access.");
      return fail("internal_error", "Root-admin assignment failed.");
    }
    return ok({ assignment_id: data, assigned: true, target_user_id: target.id });
  });
}

export async function DELETE(request: Request) {
  return withErrorHandling(async () => {
    const { profileId } = await requirePermission("admin.roles.revoke_root");
    const limited = await enforceRateLimit(`${profileId}:admin:root-governance:revoke`, "mutation");
    if (limited) return limited;
    const body = await request.json().catch(() => null);
    const parsed = revokeSchema.safeParse(body);
    if (!parsed.success) return fail("validation_failed", "Provide the target account and a reason.", { details: parsed.error.issues });
    await requireMfa();
    const supabase = await createTypedClient();
    const { data, error } = await supabase.rpc("revoke_role", {
      p_target_user: parsed.data.user_id,
      p_role_name: "root_admin",
      p_reason: parsed.data.reason,
    });
    if (error) {
      const message = error.message || "";
      if (/cannot revoke your own role/i.test(message)) return fail("unauthorized", "Self-revocation is forbidden.");
      if (/last active root_admin/i.test(message)) return fail("conflict", "The last active root administrator cannot be revoked.");
      if (/no active assignment/i.test(message)) return fail("not_found", "No active root-admin assignment exists for this account.");
      if (/missing permission/i.test(message)) return fail("missing_permission", "Root revocation is not authorized.");
      return fail("internal_error", "Root-admin revocation failed.");
    }
    return ok({ assignment_id: data, revoked: true });
  });
}
