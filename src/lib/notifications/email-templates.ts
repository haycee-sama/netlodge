/**
 * NetLodge Branded Email Template System
 *
 * Reusable HTML email components for transactional, authentication,
 * and notification emails. All templates use inline CSS for email
 * client compatibility (Gmail, Outlook, Apple Mail).
 *
 * Brand identity:
 * - Emerald primary (#107a57)
 * - Warm cream background (#faf8f5)
 * - Espresso text (#1a1a1a)
 * - Amber accent for highlights
 *
 * Logo: Uses the site URL + /netlodge-mark.svg as an external image.
 * This requires NEXT_PUBLIC_SITE_URL to be set correctly.
 */

import { getSiteUrl } from "@/lib/config/site";
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  BUSINESS_ADDRESS,
  FALLBACK_SUPPORT_EMAIL,
} from "@/lib/config/contact";

// ─── Brand Constants ──────────────────────────────────────────────────
const PRIMARY = "#107a57";
const PRIMARY_DARK = "#0a5c40";
const PRIMARY_LIGHT = "#e6f4ef";
const CREAM = "#faf8f5";
const ESPRESSO = "#1a1a1a";
const MUTED = "#6b7280";
const BORDER = "#e5e7eb";
const WHITE = "#ffffff";
const AMBER = "#d4a055";

const SITE_URL = getSiteUrl();
const LOGO_URL = `${SITE_URL}/netlodge-mark.svg`;

// ─── Helper ───────────────────────────────────────────────────────────
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ─── Email Shell ──────────────────────────────────────────────────────
interface EmailShellProps {
  title: string;
  greeting?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaHref?: string;
  secondaryText?: string;
}

function emailShell(props: EmailShellProps): string {
  const { title, greeting, bodyHtml, ctaLabel, ctaHref, secondaryText } = props;
  const supportEmail = SUPPORT_EMAIL ?? FALLBACK_SUPPORT_EMAIL;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:${CREAM};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${CREAM};padding:24px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" role="presentation" style="background:${WHITE};border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);max-width:600px;width:100%;">

        <!-- Header -->
        <tr>
          <td style="background:${PRIMARY};padding:28px 32px;">
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
              <tr>
                <td style="vertical-align:middle;">
                  <img src="${LOGO_URL}" alt="NetLodge" width="36" height="36" style="display:inline-block;vertical-align:middle;margin-right:12px;border-radius:8px;" />
                  <span style="font-size:20px;font-weight:800;color:${WHITE};vertical-align:middle;letter-spacing:-0.02em;">Net<span style="font-weight:400;">Lodge</span></span>
                </td>
                <td align="right" style="vertical-align:middle;">
                  <span style="font-size:11px;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:0.1em;">Verified Student Housing</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:36px 32px 8px;">
            <h1 style="margin:0 0 8px;color:${ESPRESSO};font-size:22px;font-weight:700;letter-spacing:-0.02em;">${escapeHtml(title)}</h1>
          </td>
        </tr>

        ${greeting ? `<tr><td style="padding:0 32px 8px;"><p style="margin:0;color:${ESPRESSO};font-size:15px;line-height:1.6;">${escapeHtml(greeting)}</p></td></tr>` : ""}

        <tr>
          <td style="padding:8px 32px 24px;">
            <div style="color:${ESPRESSO};font-size:15px;line-height:1.6;">
              ${bodyHtml}
            </div>
          </td>
        </tr>

        ${ctaLabel && ctaHref ? `
        <tr>
          <td style="padding:0 32px 28px;" align="center">
            <!--[if mso]>
            <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(ctaHref)}" style="height:48px;v-text-anchor:middle;width:220px;" arcsize="25%" strokecolor="${PRIMARY}" fillcolor="${PRIMARY}">
              <w:anchorlock/>
              <center style="color:${WHITE};font-family:sans-serif;font-size:15px;font-weight:600;">${escapeHtml(ctaLabel)}</center>
            </v:roundrect>
            <![endif]-->
            <!--[if !mso]><!-- -->
            <a href="${escapeHtml(ctaHref)}" style="display:inline-block;background:${PRIMARY};color:${WHITE};padding:14px 32px;border-radius:10px;text-decoration:none;font-size:15px;font-weight:600;letter-spacing:0.01em;border:2px solid ${PRIMARY};">
              ${escapeHtml(ctaLabel)}
            </a>
            <!--<![endif]-->
          </td>
        </tr>` : ""}

        ${secondaryText ? `<tr><td style="padding:0 32px 24px;"><p style="margin:0;color:${MUTED};font-size:13px;line-height:1.5;">${secondaryText}</p></td></tr>` : ""}

        <!-- Divider -->
        <tr><td style="padding:0 32px;"><hr style="border:none;border-top:1px solid ${BORDER};margin:0;" /></td></tr>

        <!-- Footer -->
        <tr>
          <td style="padding:20px 32px;background:${PRIMARY_LIGHT};">
            <p style="margin:0 0 8px;color:${MUTED};font-size:12px;line-height:1.5;">
              <strong style="color:${ESPRESSO};">NetLodge</strong> — Verified student accommodation around Nigerian universities.
            </p>
            <p style="margin:0;color:${MUTED};font-size:12px;line-height:1.5;">
              ${supportEmail ? `Email: <a href="mailto:${supportEmail}" style="color:${PRIMARY};text-decoration:none;">${supportEmail}</a>` : ""}
              ${SUPPORT_PHONE ? ` · Phone: ${escapeHtml(SUPPORT_PHONE)}` : ""}
              <br>
              <a href="${SITE_URL}/terms" style="color:${MUTED};text-decoration:none;">Terms</a>
              · <a href="${SITE_URL}/privacy" style="color:${MUTED};text-decoration:none;">Privacy</a>
              · <a href="${SITE_URL}/help" style="color:${MUTED};text-decoration:none;">Help Centre</a>
              · <a href="${SITE_URL}/settings" style="color:${MUTED};text-decoration:none;">Notification Preferences</a>
            </p>
            ${BUSINESS_ADDRESS ? `<p style="margin:8px 0 0;color:${MUTED};font-size:11px;">${escapeHtml(BUSINESS_ADDRESS)}</p>` : ""}
            <p style="margin:8px 0 0;color:${MUTED};font-size:11px;">© ${new Date().getFullYear()} NetLodge Technologies. Lagos, Nigeria.</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ─── Info Card (for booking/payment details) ─────────────────────────
function infoCard(rows: [string, string][]): string {
  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;color:${MUTED};font-size:13px;width:40%;">${escapeHtml(label)}</td><td style="padding:8px 0;color:${ESPRESSO};font-size:14px;font-weight:500;text-align:right;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:${CREAM};border-radius:8px;padding:16px 20px;margin:16px 0;">${rowHtml}</table>`;
}

// ─── Status Badge ─────────────────────────────────────────────────────
function statusBadge(status: string): string {
  const colors: Record<string, { bg: string; fg: string }> = {
    successful: { bg: "#dcfce7", fg: "#15803d" },
    confirmed: { bg: "#dcfce7", fg: "#15803d" },
    approved: { bg: "#dcfce7", fg: "#15803d" },
    pending: { bg: "#fef3c7", fg: "#b45309" },
    failed: { bg: "#fee2e2", fg: "#b91c1c" },
    rejected: { bg: "#fee2e2", fg: "#b91c1c" },
    cancelled: { bg: "#f3f4f6", fg: "#6b7280" },
    refunded: { bg: "#dbeafe", fg: "#1d4ed8" },
  };
  const c = colors[status.toLowerCase()] ?? colors.pending;
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  return `<span style="display:inline-block;background:${c.bg};color:${c.fg};padding:4px 12px;border-radius:6px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">${escapeHtml(label)}</span>`;
}

// ─── Public Template Functions ────────────────────────────────────────

/** Generic notification email (the default used by send-email route) */
export function notificationEmail(params: {
  recipientName?: string;
  title: string;
  body: string;
  ctaLabel?: string;
  ctaHref?: string;
}): string {
  return emailShell({
    title: params.title,
    greeting: params.recipientName ? `Hi ${params.recipientName},` : undefined,
    bodyHtml: `<p style="margin:0 0 16px;">${escapeHtml(params.body)}</p>`,
    ctaLabel: params.ctaLabel ?? "View on NetLodge",
    ctaHref: params.ctaHref ?? SITE_URL,
  });
}

/** Booking confirmation email */
export function bookingConfirmationEmail(params: {
  recipientName: string;
  bookingRef: string;
  propertyName: string;
  unitIdentifier: string;
  checkIn: string;
  checkOut: string;
  totalAmount: string;
  status: string;
}): string {
  return emailShell({
    title: "Booking Confirmation",
    greeting: `Hi ${params.recipientName},`,
    bodyHtml: `
      <p style="margin:0 0 16px;">Your booking has been confirmed. Here are the details:</p>
      ${statusBadge(params.status)}
      ${infoCard([
        ["Booking Reference", params.bookingRef],
        ["Property", params.propertyName],
        ["Unit", params.unitIdentifier],
        ["Check-in", params.checkIn],
        ["Check-out", params.checkOut],
        ["Total Amount", params.totalAmount],
      ])}
      <p style="margin:16px 0 0;color:${MUTED};font-size:13px;">Your exact property address will be shared after payment is confirmed.</p>
    `,
    ctaLabel: "View Your Booking",
    ctaHref: `${SITE_URL}/student/bookings`,
  });
}

/** Payment receipt email */
export function paymentReceiptEmail(params: {
  recipientName: string;
  receiptNo: string;
  bookingRef: string;
  propertyName: string;
  amount: string;
  status: string;
  paymentDate: string;
  gateway?: string;
}): string {
  return emailShell({
    title: "Payment Receipt",
    greeting: `Hi ${params.recipientName},`,
    bodyHtml: `
      <p style="margin:0 0 16px;">We've received your payment. Here's your receipt:</p>
      ${statusBadge(params.status)}
      ${infoCard([
        ["Receipt Number", params.receiptNo],
        ["Booking Reference", params.bookingRef],
        ["Property", params.propertyName],
        ["Amount Paid", params.amount],
        ["Payment Date", params.paymentDate],
        ...(params.gateway ? [["Payment Channel", params.gateway]] as [string, string][] : []),
      ])}
      <p style="margin:16px 0 0;color:${MUTED};font-size:13px;">You can download a full PDF receipt from your payments page.</p>
    `,
    ctaLabel: "Download Receipt",
    ctaHref: `${SITE_URL}/student/payments`,
  });
}

/** Welcome email */
export function welcomeEmail(params: {
  recipientName: string;
  role: string;
}): string {
  const roleLabel = params.role.charAt(0).toUpperCase() + params.role.slice(1);
  return emailShell({
    title: `Welcome to NetLodge, ${params.recipientName}!`,
    greeting: `Hi ${params.recipientName},`,
    bodyHtml: `
      <p style="margin:0 0 16px;">Welcome to NetLodge — the verified marketplace for student accommodation around Nigerian universities.</p>
      <p style="margin:0 0 16px;">You've registered as a <strong>${roleLabel}</strong>. Here's what you can do next:</p>
      <ul style="margin:0 0 16px;padding-left:20px;color:${ESPRESSO};font-size:15px;line-height:1.8;">
        <li>Browse verified properties near your campus</li>
        <li>View individual rooms with real photos and transparent pricing</li>
        <li>Place a hold and pay securely via Paystack</li>
        <li>Track your bookings and payments in one dashboard</li>
      </ul>
    `,
    ctaLabel: "Explore Accommodation",
    ctaHref: `${SITE_URL}/search`,
  });
}

/** Payment failed email */
export function paymentFailedEmail(params: {
  recipientName: string;
  bookingRef: string;
  propertyName: string;
  amount: string;
  failureReason?: string;
}): string {
  return emailShell({
    title: "Payment Failed",
    greeting: `Hi ${params.recipientName},`,
    bodyHtml: `
      <p style="margin:0 0 16px;">Your payment for <strong>${escapeHtml(params.propertyName)}</strong> could not be completed.</p>
      ${statusBadge("failed")}
      ${infoCard([
        ["Booking Reference", params.bookingRef],
        ["Property", params.propertyName],
        ["Amount", params.amount],
        ...(params.failureReason ? [["Reason", params.failureReason]] as [string, string][] : []),
      ])}
      <p style="margin:16px 0 0;color:${MUTED};font-size:13px;">Your booking hold is still active. You can retry the payment from your bookings page.</p>
    `,
    ctaLabel: "Retry Payment",
    ctaHref: `${SITE_URL}/student/bookings`,
  });
}

/** Property verification result email */
export function verificationResultEmail(params: {
  recipientName: string;
  propertyName: string;
  approved: boolean;
  notes?: string;
}): string {
  return emailShell({
    title: params.approved ? "Property Verified ✓" : "Verification Update",
    greeting: `Hi ${params.recipientName},`,
    bodyHtml: `
      <p style="margin:0 0 16px;">Your property <strong>${escapeHtml(params.propertyName)}</strong> has been ${params.approved ? "verified and is now publicly listed" : "reviewed and requires attention"}.</p>
      ${statusBadge(params.approved ? "approved" : "pending")}
      ${params.notes ? `<p style="margin:16px 0 0;color:${MUTED};font-size:13px;">Reviewer notes: ${escapeHtml(params.notes)}</p>` : ""}
    `,
    ctaLabel: params.approved ? "View Your Properties" : "Update Property",
    ctaHref: `${SITE_URL}/landlord/properties`,
  });
}
