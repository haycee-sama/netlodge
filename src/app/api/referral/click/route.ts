import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/referral/click
 *
 * Logs a referral link click. Called when a user lands on /register?ref=CODE.
 * Body: { code } (the referral code from the URL)
 *
 * This is an anonymous endpoint — no auth required. It just records the
 * click so the agent can see traffic stats.
 *
 * Phase 2B Milestone 5 fix: Uses admin client to verify the referral code
 * belongs to an eligible agent (has 'agent' role in user_roles) before
 * recording the agent_id. Prevents attribution to non-agent accounts.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { code } = body;

    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Referral code is required" }, { status: 400 });
    }

    // Use admin client to look up the agent by referral_code on profiles
    // and verify they have an 'agent' role (eligibility check)
    const admin = createAdminClient();
    const { data: agent } = await admin
      .from("profiles")
      .select("id")
      .eq("referral_code", code)
      .single();

    let agentId: string | null = null;

    if (agent) {
      // Verify the agent has an active 'agent' role
      const { data: agentRoles } = await admin
        .from("user_roles")
        .select("role")
        .eq("user_id", agent.id);
      const isAgent = (agentRoles ?? []).some((r: { role: string }) => r.role === "agent");
      if (isAgent) {
        agentId = agent.id;
      }
    }

    // Log the click (even if the agent isn't found — we still track the code)
    const supabase = await createClient();
    await supabase.from("referral_clicks").insert({
      referral_code: code,
      agent_id: agentId,
      ip_address: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      user_agent: request.headers.get("user-agent") ?? null,
    });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
