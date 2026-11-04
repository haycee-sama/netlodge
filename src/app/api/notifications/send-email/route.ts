import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { validateOrigin } from "@/lib/security/api-security";
import { getSiteUrl } from "@/lib/config/site";
import { sanitizeMessage } from "@/lib/utils/error-sanitize";

/**
 * POST /api/notifications/send-email
 *
 * Internal endpoint called after a notification is created to send an
 * email if the user has email_enabled = true in their notification
 * preferences.
 *
 * Body: { userId, type, title, body, href }
 *
 * Uses Resend (https://resend.com) — requires RESEND_API_KEY env var.
 * If the key is not set, the endpoint returns 200 silently (email
 * sending is optional — the in-app notification is still created).
 *
 * Required env vars:
 *   RESEND_API_KEY     — API key from resend.com (set this to enable email)
 *   RESEND_FROM_EMAIL  — Verified sender address (defaults to notifications@netlodge.com)
 *   NEXT_PUBLIC_SITE_URL — Used for links in the email body
 */
export async function POST(request: NextRequest) {
  // CSRF protection
  const originError = validateOrigin(request);
  if (originError) return originError;

  try {
    const body = await request.json();
    const { userId, type, title, body: notifBody, href } = body;

    if (!userId || !title) {
      return NextResponse.json({ error: "userId and title are required" }, { status: 400 });
    }

    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL ?? "notifications@netlodge.com";

    // If no API key is configured, silently skip — the in-app notification
    // is still created. This allows the app to work without email.
    if (!apiKey) {
      return NextResponse.json({ success: true, emailSent: false, reason: "RESEND_API_KEY not configured" });
    }

    const supabase = await createClient();

    // Check if the user has email notifications enabled
    const { data: prefs } = await supabase
      .from("notification_preferences")
      .select("email_enabled")
      .eq("user_id", userId)
      .single();

    // If no prefs row, default to email_enabled = true (the DB default)
    const emailEnabled = prefs?.email_enabled ?? true;
    if (!emailEnabled) {
      return NextResponse.json({ success: true, emailSent: false, reason: "User has email notifications disabled" });
    }

    // Get the user's email
    const { data: profile } = await supabase
      .from("profiles")
      .select("email, first_name")
      .eq("id", userId)
      .single();

    if (!profile?.email) {
      return NextResponse.json({ success: true, emailSent: false, reason: "No email address on file" });
    }

    // Send the email via Resend using the branded template system
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);

    const siteUrl = getSiteUrl();
    const link = href ? `${siteUrl}${href}` : siteUrl;

    // Use the branded email template system
    const { notificationEmail } = await import("@/lib/notifications/email-templates");
    const html = notificationEmail({
      recipientName: profile.first_name || undefined,
      title,
      body: notifBody ?? "",
      ctaLabel: "View on NetLodge",
      ctaHref: link,
    });

    const { error: sendError } = await resend.emails.send({
      from: `NetLodge <${fromEmail}>`,
      to: profile.email,
      subject: title,
      html,
    });

    if (sendError) {
      console.error("[email] Resend error:", sendError.message);
      return NextResponse.json({ success: true, emailSent: false, reason: sendError.message });
    }

    return NextResponse.json({ success: true, emailSent: true });
  } catch (err) {
    console.error("[email] Error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: true, emailSent: false, reason: "Internal error" });
  }
}
