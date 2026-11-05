import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { securityCheck } from "@/lib/security/api-security";

/**
 * POST /api/referral/click
 *
 * Logs a referral link click. Called when a user lands on /register?ref=CODE.
 * Body: { code } (the referral code from the URL)
 *
 * This is an anonymous endpoint — no auth required. It records the
 * click so the referrer can see traffic stats.
 *
 * Rate limited (capacity 20, refill 1/sec) to prevent click spam.
 */
export async function POST(request: NextRequest) {
  const sec = await securityCheck(request, "referral-click", { capacity: 20, refillPerSecond: 1 });
  if (sec) return sec;

  try {
    const body = await request.json();
    const { code } = body;

    if (!code || typeof code !== "string" || code.length > 50) {
      return NextResponse.json({ error: "Invalid referral code" }, { status: 400 });
    }

    // Look up the referrer by referral_code on profiles (any role, not just agents)
    const admin = createAdminClient();
    const { data: referrer } = await admin
      .from("profiles")
      .select("id")
      .eq("referral_code", code)
      .single();

    // Log the click (even if the referrer isn't found — we still track the code)
    const supabase = await createClient();
    await supabase.from("referral_clicks").insert({
      referral_code: code,
      agent_id: referrer?.id ?? null,  // column name is agent_id but holds any referrer
      ip_address: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      user_agent: request.headers.get("user-agent") ?? null,
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
