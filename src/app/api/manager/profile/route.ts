import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * Manager profile + permissions API.
 *
 * Backed by the `manager_profiles` and `manager_permissions` tables
 * (migration 0001_schema.sql). RLS lets a manager read/update their own
 * profile and read their own permissions.
 */

interface ManagerProfileRow {
  user_id: string;
  display_name: string;
  employer_user_id: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

interface ProfileResponse {
  profile: {
    user_id: string;
    display_name: string;
    employer_user_id: string | null;
    active: boolean;
    created_at: string;
  };
  permissions: string[];
}

const VALID_PERMISSIONS = new Set<string>([
  "manage_inventory",
  "manage_bookings",
  "manage_availability",
  "record_inspections",
  "view_assigned_finances",
]);

/**
 * Verify the authenticated user is a property manager. Returns the user or
 * a 401/403 NextResponse.
 */
async function requireManager(): Promise<
  { ok: true; userId: string; supabase: Awaited<ReturnType<typeof createClient>> } | NextResponse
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
 * GET /api/manager/profile
 * Returns the manager's profile + permissions. If no profile exists yet,
 * returns an empty profile with default permissions (empty array).
 */
export async function GET(request: NextRequest) {
  const sec = await securityCheck(request, "manager-profile", {
    capacity: 20,
    refillPerSecond: 1,
  });
  if (sec) return sec;

  const authResult = await requireManager();
  if (!(authResult as { ok: true }).ok) return authResult as NextResponse;
  const { userId, supabase } = authResult as {
    ok: true;
    userId: string;
    supabase: Awaited<ReturnType<typeof createClient>>;
  };

  // Fetch the manager profile row (may not exist yet).
  const { data: profileRow, error: profileErr } = await supabase
    .from("manager_profiles")
    .select("user_id, display_name, employer_user_id, active, created_at, updated_at")
    .eq("user_id", userId)
    .maybeSingle<ManagerProfileRow>();

  if (profileErr) {
    return NextResponse.json(
      { error: sanitizeMessage(profileErr.message) },
      { status: 500 },
    );
  }

  // Fetch the manager's permission rows.
  const { data: permissionRows, error: permErr } = await supabase
    .from("manager_permissions")
    .select("permission")
    .eq("user_id", userId);

  if (permErr) {
    return NextResponse.json(
      { error: sanitizeMessage(permErr.message) },
      { status: 500 },
    );
  }

  const permissions: string[] = (permissionRows ?? [])
    .map((r: { permission: string }) => r.permission)
    .filter((p: string) => VALID_PERMISSIONS.has(p));

  // Build the response shape. If no profile row exists, return an empty
  // profile scaffold so the frontend can render the form.
  const profile: ProfileResponse["profile"] = profileRow
    ? {
        user_id: profileRow.user_id,
        display_name: profileRow.display_name,
        employer_user_id: profileRow.employer_user_id,
        active: profileRow.active,
        created_at: profileRow.created_at,
      }
    : {
        user_id: userId,
        display_name: "",
        employer_user_id: null,
        active: true,
        created_at: new Date().toISOString(),
      };

  return NextResponse.json({ profile, permissions } satisfies ProfileResponse);
}

/**
 * PATCH /api/manager/profile
 * Body: { displayName?: string; active?: boolean }
 * Upserts (creates if missing) the manager_profiles row and returns the
 * updated profile.
 */
export async function PATCH(request: NextRequest) {
  const sec = await securityCheck(request, "manager-profile", {
    capacity: 20,
    refillPerSecond: 1,
  });
  if (sec) return sec;

  const authResult = await requireManager();
  if (!(authResult as { ok: true }).ok) return authResult as NextResponse;
  const { userId, supabase } = authResult as {
    ok: true;
    userId: string;
    supabase: Awaited<ReturnType<typeof createClient>>;
  };

  let body: { displayName?: unknown; active?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Build the upsert payload from the provided fields.
  const patch: Record<string, unknown> = {
    user_id: userId,
    updated_at: new Date().toISOString(),
  };

  if (body.displayName !== undefined) {
    if (typeof body.displayName !== "string") {
      return NextResponse.json(
        { error: "displayName must be a string" },
        { status: 400 },
      );
    }
    const trimmed = body.displayName.trim();
    if (trimmed.length === 0) {
      return NextResponse.json(
        { error: "Display name cannot be empty" },
        { status: 400 },
      );
    }
    if (trimmed.length > 120) {
      return NextResponse.json(
        { error: "Display name must be 120 characters or fewer" },
        { status: 400 },
      );
    }
    patch.display_name = trimmed;
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      return NextResponse.json(
        { error: "active must be a boolean" },
        { status: 400 },
      );
    }
    patch.active = body.active;
  }

  // If display_name wasn't provided but we're inserting for the first time,
  // fall back to the user's profile name so the NOT NULL constraint holds.
  if (patch.display_name === undefined) {
    const { data: existing } = await supabase
      .from("manager_profiles")
      .select("display_name")
      .eq("user_id", userId)
      .maybeSingle<{ display_name: string }>();

    if (!existing) {
      const { data: profileRow } = await supabase
        .from("profiles")
        .select("first_name, last_name")
        .eq("id", userId)
        .maybeSingle<{ first_name: string | null; last_name: string | null }>();

      const fallback =
        [profileRow?.first_name, profileRow?.last_name]
          .filter(Boolean)
          .join(" ")
          .trim() || "Property manager";
      patch.display_name = fallback;
    }
  }

  const { data: upserted, error: upsertErr } = await supabase
    .from("manager_profiles")
    .upsert(patch, { onConflict: "user_id" })
    .select("user_id, display_name, employer_user_id, active, created_at")
    .single<ManagerProfileRow>();

  if (upsertErr) {
    return NextResponse.json(
      { error: sanitizeMessage(upsertErr.message) },
      { status: 500 },
    );
  }

  return NextResponse.json({
    profile: {
      user_id: upserted.user_id,
      display_name: upserted.display_name,
      employer_user_id: upserted.employer_user_id,
      active: upserted.active,
      created_at: upserted.created_at,
    },
  });
}
