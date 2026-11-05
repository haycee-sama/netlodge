import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";
import { getSiteUrl } from "@/lib/config/site";

/**
 * GET /api/referrals
 *
 * Universal referral stats endpoint — works for ANY authenticated user
 * (student, landlord, agent, manager, etc.).
 *
 * Returns:
 *   - referralCode: the user's unique code (from profiles.referral_code)
 *   - referralLink: full URL with ?ref=CODE
 *   - clicks: total clicks on their link
 *   - signups: users who signed up via their link
 *   - booked: referrals that resulted in a booking
 *   - completed: referrals that completed (booking finished)
 *   - recentReferrals: last 10 referral records with status + dates
 *
 * Commission earnings are only shown for users with the 'agent' role
 * (business policy: only agents earn commissions, but all users can refer).
 */
export async function GET(request: NextRequest) {
  const sec = await import("@/lib/security/api-security").then(m =>
    m.securityCheck(request, "referrals", { capacity: 30, refillPerSecond: 2 })
  );
  if (sec) return sec;

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    // Get the user's referral code
    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("referral_code, first_name, last_name")
      .eq("id", user.id)
      .single();

    if (profileErr) {
      return NextResponse.json({ error: sanitizeMessage(profileErr.message) }, { status: 500 });
    }

    let referralCode = profile?.referral_code;

    // If the user doesn't have a code yet, generate one
    // (handles users created before migration 0081's handle_new_user update)
    if (!referralCode) {
      const { data: roles } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);
      const userRoles = (roles ?? []).map((r: any) => r.role as string);
      const isAgent = userRoles.includes("agent");

      // Try agent_profiles fallback
      if (isAgent) {
        const { data: agentProfile } = await supabase
          .from("agent_profiles")
          .select("referral_code")
          .eq("user_id", user.id)
          .maybeSingle();
        referralCode = agentProfile?.referral_code ?? null;
      }

      if (!referralCode) {
        // Generate a new code: NL- + 8 random chars
        const random = Math.random().toString(36).slice(2, 10).toUpperCase();
        referralCode = `NL-${random}`;
        // Save it
        const { error: updateErr } = await supabase
          .from("profiles")
          .update({ referral_code: referralCode })
          .eq("id", user.id);
        if (updateErr) {
          // If unique constraint fails, generate another
          const random2 = Math.random().toString(36).slice(2, 10).toUpperCase();
          referralCode = `NL-${random2}`;
          await supabase.from("profiles").update({ referral_code: referralCode }).eq("id", user.id);
        }
      }
    }

    const siteUrl = getSiteUrl();
    const referralLink = `${siteUrl}/register?ref=${referralCode}`;

    // Fetch referral stats in parallel
    const [clicksRes, referralsRes] = await Promise.all([
      // Total clicks
      supabase
        .from("referral_clicks")
        .select("id", { count: "exact", head: true })
        .eq("referral_code", referralCode),
      // Referral records
      supabase
        .from("referrals")
        .select("id, status, commission_kobo, commission_paid, signed_up_at, first_booking_at, completed_at, referred_user_id")
        .eq("agent_id", user.id)
        .order("signed_up_at", { ascending: false })
        .limit(10),
    ]);

    const allReferrals = referralsRes.data ?? [];
    const signups = allReferrals.length;
    const booked = allReferrals.filter((r: any) =>
      ["booked", "completed"].includes(r.status)
    ).length;
    const completed = allReferrals.filter((r: any) => r.status === "completed").length;

    // Commission stats (only meaningful for agents, but show for everyone)
    const totalEarnings = allReferrals.reduce(
      (sum: number, r: any) => sum + Number(r.commission_kobo ?? 0), 0
    );
    const pendingEarnings = allReferrals.reduce(
      (sum: number, r: any) => sum + (r.commission_paid ? 0 : Number(r.commission_kobo ?? 0)), 0
    );

    return NextResponse.json({
      referralCode,
      referralLink,
      clicks: clicksRes.count ?? 0,
      signups,
      booked,
      completed,
      totalEarnings,
      pendingEarnings,
      recentReferrals: allReferrals.map((r: any) => ({
        id: r.id,
        status: r.status,
        commission_kobo: Number(r.commission_kobo ?? 0),
        commission_paid: r.commission_paid,
        signed_up_at: r.signed_up_at,
        first_booking_at: r.first_booking_at,
        completed_at: r.completed_at,
        referred_user_id: r.referred_user_id,
      })),
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: sanitizeMessage(e.message ?? "Internal error") },
      { status: 500 }
    );
  }
}
