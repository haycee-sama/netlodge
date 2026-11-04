import { NextRequest, NextResponse } from "next/server";
import { securityCheck } from "@/lib/security/api-security";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";
import {
  submitSettingChange,
  reauthenticateWithPassword,
} from "@/lib/supabase/admin-service";

/**
 * POST /api/admin/settings/submit
 *
 * Submit a pending platform setting change. The caller must:
 *   1. Be authenticated as a super_admin (enforced by submitSettingChange)
 *   2. Reauthenticate by providing their current password — we verify
 *      it via Supabase Auth's signInWithPassword before recording the change
 *
 * Body:
 *   { settingKey: string,
 *     newValue: string,
 *     reason: string,
 *     currentPassword: string }  // reauthentication
 *
 * The change is recorded as 'pending'. For high-impact categories
 * (commission, payments, security, requires_reauth=true), a DIFFERENT
 * super_admin must approve it via /api/admin/settings/changes/[id]/approve
 * before it's applied to platform_settings.
 *
 * Related: NL-O-CONFIG-001 (Configure platform settings)
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "admin-settings-submit", {
    capacity: 10,
    refillPerSecond: 1,
  });
  if (sec) return sec;

  let body: {
    settingKey?: string;
    newValue?: string;
    reason?: string;
    currentPassword?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // Basic input validation
  if (!body.settingKey || typeof body.settingKey !== "string") {
    return NextResponse.json({ error: "settingKey is required" }, { status: 400 });
  }
  if (!body.newValue || typeof body.newValue !== "string") {
    return NextResponse.json({ error: "newValue is required" }, { status: 400 });
  }
  if (!body.reason || typeof body.reason !== "string" || body.reason.trim().length < 10) {
    return NextResponse.json(
      { error: "reason is required and must be at least 10 characters" },
      { status: 400 },
    );
  }
  if (!body.currentPassword || typeof body.currentPassword !== "string") {
    return NextResponse.json(
      { error: "currentPassword is required for reauthentication" },
      { status: 400 },
    );
  }

  // Step 1: Get the current user's email from their session
  const cookieStore = await cookies();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // called from Server Component — middleware refreshes sessions
        }
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !user.email) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  // Step 2: Reauthenticate — verify the current password
  const reauthResult = await reauthenticateWithPassword(user.email, body.currentPassword);
  if (reauthResult.error) {
    return NextResponse.json(
      { error: "Reauthentication failed: " + reauthResult.error },
      { status: 401 },
    );
  }

  // Step 3: Submit the change (RPC validates super_admin role + records audit)
  const result = await submitSettingChange(
    {
      settingKey: body.settingKey,
      newValue: body.newValue,
      reason: body.reason.trim(),
    },
    request,
  );

  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    {
      ...result.data,
      message:
        "Change submitted. A different super_admin must approve it before it's applied (high-impact changes require dual approval).",
    },
    { status: 201 },
  );
}
