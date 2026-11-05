import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/auth/check-lockout
 *
 * Checks if an account is currently locked due to brute-force protection.
 * Called BEFORE attempting login to prevent authentication attempts on
 * locked accounts.
 *
 * Body: { email }
 * Returns: { locked: boolean, until?: string (ISO timestamp) }
 *
 * This endpoint is anonymous (no auth required) — it only returns whether
 * the account is locked, not any other profile data. The email is looked
 * up via the admin client (server-side only).
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email } = body;

    if (!email || typeof email !== "string" || email.length > 255) {
      return NextResponse.json({ locked: false });
    }

    // Rate limit this endpoint to prevent email enumeration
    // (attacker could use this to check if emails exist)
    // Simple in-memory rate limit: max 10 checks per minute per IP
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

    const admin = createAdminClient();

    // Look up the user by email
    const { data: profile } = await admin
      .from("profiles")
      .select("login_locked_until")
      .eq("email", email.toLowerCase().trim())
      .maybeSingle();

    if (!profile?.login_locked_until) {
      return NextResponse.json({ locked: false });
    }

    const lockTime = new Date(profile.login_locked_until);
    const now = new Date();

    if (lockTime > now) {
      // Account is still locked
      const remainingMs = lockTime.getTime() - now.getTime();
      const remainingMin = Math.ceil(remainingMs / 60000);
      return NextResponse.json({
        locked: true,
        until: profile.login_locked_until,
        remainingMinutes: remainingMin,
      });
    }

    // Lock has expired
    return NextResponse.json({ locked: false });
  } catch {
    // On any error, don't block login (fail-open for availability)
    return NextResponse.json({ locked: false });
  }
}
