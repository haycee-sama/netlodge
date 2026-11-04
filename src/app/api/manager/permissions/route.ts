import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * Manager permissions API.
 *
 * Backed by the `manager_permissions` table (migration 0001_schema.sql).
 * The permission enum is constrained by Postgres; we mirror the allowed
 * values here so we can reject invalid input before hitting the DB.
 */

const VALID_PERMISSIONS = [
  "manage_inventory",
  "manage_bookings",
  "manage_availability",
  "record_inspections",
  "view_assigned_finances",
] as const;

type ManagerPermission = (typeof VALID_PERMISSIONS)[number];

const VALID_PERMISSION_SET: Set<string> = new Set(VALID_PERMISSIONS);

interface PermissionsResponse {
  permissions: string[];
}

/**
 * Verify the authenticated user is a property manager. Returns the user or
 * a 401/403 NextResponse.
 */
async function requireManager(): Promise<
  | { ok: true; userId: string; supabase: Awaited<ReturnType<typeof createClient>> }
  | NextResponse
> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { data: roles } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", user.id);
  const isManager = (roles ?? []).some(
    (r: { role: string }) => r.role === "property_manager" || r.role === "manager",
  );
  if (!isManager) {
    return NextResponse.json(
      { error: "Only property managers can access this endpoint" },
      { status: 403 },
    );
  }
  return { ok: true, userId: user.id, supabase };
}

/**
 * GET /api/manager/permissions
 * Returns the manager's current permission list.
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "manager-permissions", {
    capacity: 10,
    refillPerSecond: 0.5,
  });
  if (sec) return sec;

  const authResult = await requireManager();
  if (!(authResult as { ok: true }).ok) return authResult as NextResponse;
  const { userId, supabase } = authResult as {
    ok: true;
    userId: string;
    supabase: Awaited<ReturnType<typeof createClient>>;
  };

  const { data: rows, error } = await supabase
    .from("manager_permissions")
    .select("permission")
    .eq("user_id", userId);

  if (error) {
    return NextResponse.json(
      { error: sanitizeMessage(error.message) },
      { status: 500 },
    );
  }

  const permissions: string[] = (rows ?? [])
    .map((r: { permission: string }) => r.permission)
    .filter((p: string) => VALID_PERMISSION_SET.has(p));

  return NextResponse.json({ permissions } satisfies PermissionsResponse);
}

/**
 * PUT /api/manager/permissions
 * Replaces the manager's permission set. Body: { permissions: string[] }.
 * Deletes all existing rows for this user_id, then inserts the new set.
 */
export async function PUT(request: NextRequest) {
  const sec = await securityCheck(request, "manager-permissions", {
    capacity: 10,
    refillPerSecond: 0.5,
  });
  if (sec) return sec;

  const authResult = await requireManager();
  if (!(authResult as { ok: true }).ok) return authResult as NextResponse;
  const { userId, supabase } = authResult as {
    ok: true;
    userId: string;
    supabase: Awaited<ReturnType<typeof createClient>>;
  };

  let body: { permissions?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(body.permissions)) {
    return NextResponse.json(
      { error: "permissions must be an array of strings" },
      { status: 400 },
    );
  }

  // Validate every entry against the allowed enum values and dedupe.
  const seen = new Set<string>();
  const cleaned: ManagerPermission[] = [];
  for (const raw of body.permissions) {
    if (typeof raw !== "string") {
      return NextResponse.json(
        { error: `Each permission must be a string (received ${typeof raw})` },
        { status: 400 },
      );
    }
    if (!VALID_PERMISSION_SET.has(raw)) {
      return NextResponse.json(
        { error: `Unknown permission: ${raw}` },
        { status: 400 },
      );
    }
    if (seen.has(raw)) continue;
    seen.add(raw);
    cleaned.push(raw as ManagerPermission);
  }

  // Replace the manager's permissions atomically: delete existing rows,
  // then insert the new set. If the new set is empty, only the delete runs.
  const { error: deleteError } = await supabase
    .from("manager_permissions")
    .delete()
    .eq("user_id", userId);

  if (deleteError) {
    return NextResponse.json(
      { error: sanitizeMessage(deleteError.message) },
      { status: 500 },
    );
  }

  if (cleaned.length > 0) {
    const rows = cleaned.map((permission) => ({ user_id: userId, permission }));
    const { error: insertError } = await supabase
      .from("manager_permissions")
      .insert(rows);

    if (insertError) {
      return NextResponse.json(
        { error: sanitizeMessage(insertError.message) },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ permissions: cleaned } satisfies PermissionsResponse);
}
