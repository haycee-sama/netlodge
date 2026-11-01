"use client";

import { jsPDF } from "jspdf";
import type { PaymentWithBooking } from "@/lib/supabase/payment-service";
import { formatNgn, formatDateTime, formatDate } from "@/lib/utils/format";

/**
 * NetLodge Branded Payment Receipt — Professional Financial Document
 *
 * Generates a premium PDF receipt with:
 * - Official NetLodge logo (loaded from SVG, converted to PNG canvas)
 * - Warm Architectural Minimalism design language
 * - Structured sections: header, payment summary, customer info,
 *   booking details, itemised breakdown, payment details, footer
 * - Status-aware (only marks successful payments as "PAID")
 *
 * The logo is loaded asynchronously from /netlodge-mark.svg,
 * converted to a PNG data URL via canvas, then embedded in the PDF
 * using doc.addImage().
 */

interface ReceiptOptions {
  recipientLabel?: string;
  recipientName?: string;
  recipientEmail?: string;
}

// ─── Brand Colors ─────────────────────────────────────────────────────
const COLORS = {
  PRIMARY: [16, 122, 87] as [number, number, number],
  PRIMARY_DARK: [10, 92, 64] as [number, number, number],
  CREAM: [250, 248, 245] as [number, number, number],
  BONE: [245, 243, 238] as [number, number, number],
  ESPRESSO: [26, 26, 26] as [number, number, number],
  MUTED: [107, 114, 128] as [number, number, number],
  BORDER: [229, 231, 235] as [number, number, number],
  WHITE: [255, 255, 255] as [number, number, number],
  AMBER: [212, 160, 85] as [number, number, number],
  SUCCESS: [21, 128, 61] as [number, number, number],
  SUCCESS_BG: [220, 252, 231] as [number, number, number],
  WARNING: [180, 83, 9] as [number, number, number],
  WARNING_BG: [254, 243, 199] as [number, number, number],
  DANGER: [185, 28, 28] as [number, number, number],
  DANGER_BG: [254, 226, 226] as [number, number, number],
};

/**
 * Loads the NetLodge logo SVG, converts it to a PNG data URL.
 * Returns null if the logo can't be loaded (falls back to text).
 */
async function loadLogoPng(): Promise<string | null> {
  try {
    const response = await fetch("/netlodge-mark.svg");
    const svgText = await response.text();

    // Create an image from the SVG
    const img = new Image();
    const svgBlob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(svgBlob);

    return new Promise((resolve) => {
      img.onload = () => {
        // Render to canvas at 2x for crisp PDF quality
        const canvas = document.createElement("canvas");
        const size = 120;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  } catch {
    return null;
  }
}

/**
 * Downloads a branded PDF receipt for a payment.
 * Async because it needs to load the logo image first.
 */
export async function downloadPaymentReceiptPdf(
  p: PaymentWithBooking,
  opts: ReceiptOptions = {},
): Promise<void> {
  const logoDataUrl = await loadLogoPng();
  generateReceipt(p, opts, logoDataUrl);
}

function generateReceipt(
  p: PaymentWithBooking,
  opts: ReceiptOptions,
  logoDataUrl: string | null,
): void {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  // ═══ HEADER ═══════════════════════════════════════════════════════
  // Cream top strip
  doc.setFillColor(...COLORS.CREAM);
  doc.rect(0, 0, pageWidth, 110, "F");

  // Logo
  const logoSize = 44;
  const logoX = margin;
  const logoY = 22;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, "PNG", logoX, logoY, logoSize, logoSize);
    } catch {
      drawTextLogo(doc, logoX, logoY, logoSize);
    }
  } else {
    drawTextLogo(doc, logoX, logoY, logoSize);
  }

  // Brand wordmark
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(...COLORS.ESPRESSO);
  doc.text("Net", logoX + logoSize + 10, logoY + 22);
  doc.setTextColor(...COLORS.PRIMARY);
  doc.text("Lodge", logoX + logoSize + 10 + doc.getTextWidth("Net"), logoY + 22);

  // Tagline
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.MUTED);
  doc.text("Verified student accommodation, protected payments", logoX + logoSize + 10, logoY + 36);

  // Document title (right-aligned)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.PRIMARY);
  doc.text("PAYMENT RECEIPT", pageWidth - margin, logoY + 22, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.MUTED);
  doc.text(`Issued ${formatDateTime(new Date().toISOString())}`, pageWidth - margin, logoY + 36, { align: "right" });

  y = 110;

  // ═══ STATUS BADGE ══════════════════════════════════════════════════
  const statusColors = getStatusColors(p.status);
  const statusLabel = p.status === "successful" ? "PAYMENT CONFIRMED" : p.status.toUpperCase();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const badgeWidth = doc.getTextWidth(statusLabel) + 24;
  doc.setFillColor(...statusColors.bg);
  doc.roundedRect(margin, y, badgeWidth, 22, 4, 4, "F");
  doc.setTextColor(...statusColors.fg);
  doc.text(statusLabel, margin + 12, y + 15);
  y += 36;

  // ═══ PAYMENT SUMMARY (prominent amount) ════════════════════════════
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.MUTED);
  doc.text("AMOUNT PAID", margin, y);
  y += 20;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(28);
  doc.setTextColor(...COLORS.PRIMARY);
  doc.text(formatNgn(p.amount_kobo), margin, y);
  y += 8;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.MUTED);
  const summaryLine = `${p.currency} · ${formatDateTime(p.initiated_at)}`;
  doc.text(summaryLine, margin, y + 4);
  y += 24;

  // ═══ DIVIDER ═══════════════════════════════════════════════════════
  drawDivider(doc, margin, y, pageWidth - margin);
  y += 20;

  // ═══ TWO-COLUMN: CUSTOMER + RECEIPT INFO ═══════════════════════════
  const colWidth = (contentWidth - 30) / 2;
  const leftCol = margin;
  const rightCol = margin + colWidth + 30;

  // Left: Customer
  drawSectionLabel(doc, "CUSTOMER", leftCol, y);
  y += 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.ESPRESSO);
  doc.text(opts.recipientName ?? "—", leftCol, y);
  y += 13;
  if (opts.recipientEmail) {
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.MUTED);
    doc.text(opts.recipientEmail, leftCol, y);
    y += 13;
  }
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.MUTED);
  doc.text(`${opts.recipientLabel ?? "Student"} account`, leftCol, y);

  // Right: Receipt info (reset y)
  let yRight = y - (opts.recipientEmail ? 26 : 13) - 13;
  drawSectionLabel(doc, "RECEIPT DETAILS", rightCol, yRight);
  yRight += 14;

  const receiptRows: [string, string][] = [
    ["Receipt No.", p.reference],
  ];
  if (p.gateway_reference) {
    receiptRows.push(["Paystack Ref.", p.gateway_reference]);
  }
  if (p.confirmed_at) {
    receiptRows.push(["Confirmed", formatDateTime(p.confirmed_at)]);
  }

  for (const [label, value] of receiptRows) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.MUTED);
    doc.text(label, rightCol, yRight);
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.ESPRESSO);
    doc.text(value, pageWidth - margin, yRight, { align: "right" });
    yRight += 14;
  }

  y = Math.max(y, yRight) + 20;

  // ═══ DIVIDER ═══════════════════════════════════════════════════════
  drawDivider(doc, margin, y, pageWidth - margin);
  y += 20;

  // ═══ BOOKING DETAILS ═══════════════════════════════════════════════
  const booking = p.bookings;
  if (booking) {
    drawSectionLabel(doc, "BOOKING INFORMATION", margin, y);
    y += 16;

    const bookingRows: [string, string][] = [
      ["Booking Reference", booking.reference],
      ["Property", booking.properties?.name ?? "—"],
    ];
    // @ts-expect-error — check_in/check_out may exist on the booking object
    if (booking.check_in) bookingRows.push(["Check-in Date", formatDate(booking.check_in)]);
    // @ts-expect-error — check_in/check_out may exist on the booking object
    if (booking.check_out) bookingRows.push(["Check-out Date", formatDate(booking.check_out)]);

    for (const [label, value] of bookingRows) {
      drawDetailRow(doc, label, String(value), margin, pageWidth - margin, y);
      y += 15;
    }
    y += 10;
  }

  // ═══ PAYMENT BREAKDOWN ═════════════════════════════════════════════
  drawSectionLabel(doc, "PAYMENT BREAKDOWN", margin, y);
  y += 8;

  // Highlighted box for amounts
  const breakdownStartY = y + 4;
  const breakdownRows: { label: string; value: string; bold?: boolean; color?: [number, number, number] }[] = [
    { label: "Amount", value: formatNgn(p.amount_kobo) },
    { label: "Payment Gateway Fee", value: `−${formatNgn(p.fee_kobo)}`, color: COLORS.DANGER },
    {
      label: opts.recipientLabel === "landlord" ? "Net to Landlord" : "Net Amount",
      value: formatNgn(p.net_kobo),
      color: COLORS.SUCCESS,
    },
  ];

  // Calculate box height
  const boxHeight = breakdownRows.length * 18 + 40;

  // Draw box
  doc.setFillColor(...COLORS.CREAM);
  doc.roundedRect(margin, breakdownStartY, contentWidth, boxHeight, 8, 8, "F");

  let boxY = breakdownStartY + 20;
  for (const row of breakdownRows) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.MUTED);
    doc.text(row.label, margin + 16, boxY);
    doc.setTextColor(...(row.color ?? COLORS.ESPRESSO));
    doc.text(row.value, pageWidth - margin - 16, boxY, { align: "right" });
    boxY += 18;
  }

  // Divider line inside box
  doc.setDrawColor(...COLORS.BORDER);
  doc.setLineWidth(0.5);
  doc.line(margin + 16, boxY, pageWidth - margin - 16, boxY);
  boxY += 16;

  // Total
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...COLORS.ESPRESSO);
  doc.text("Total Paid", margin + 16, boxY);
  doc.setTextColor(...COLORS.PRIMARY);
  doc.setFontSize(16);
  doc.text(formatNgn(p.amount_kobo), pageWidth - margin - 16, boxY, { align: "right" });

  y = breakdownStartY + boxHeight + 20;

  // ═══ FAILURE REASON ════════════════════════════════════════════════
  if (p.failure_reason) {
    doc.setFillColor(...COLORS.DANGER_BG);
    doc.roundedRect(margin, y, contentWidth, 44, 6, 6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...COLORS.DANGER);
    doc.text("Payment Failure Reason", margin + 12, y + 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...COLORS.ESPRESSO);
    const lines = doc.splitTextToSize(p.failure_reason, contentWidth - 24);
    doc.text(lines, margin + 12, y + 30);
    y += 54;
  }

  // ═══ PAYMENT DETAILS ═══════════════════════════════════════════════
  drawSectionLabel(doc, "PAYMENT DETAILS", margin, y);
  y += 16;

  const payDetailRows: [string, string][] = [
    ["Date Initiated", formatDateTime(p.initiated_at)],
    ["Payment Channel", p.channel.toUpperCase()],
    ["Currency", p.currency],
  ];
  if (p.gateway_reference) {
    payDetailRows.push(["Paystack Reference", p.gateway_reference]);
  }
  payDetailRows.push(["Backend Verified", p.confirmed_by_backend ? "Yes" : "No"]);

  for (const [label, value] of payDetailRows) {
    drawDetailRow(doc, label, value, margin, pageWidth - margin, y);
    y += 15;
  }

  // ═══ FOOTER ════════════════════════════════════════════════════════
  const footerY = pageHeight - 70;
  doc.setDrawColor(...COLORS.BORDER);
  doc.setLineWidth(0.5);
  doc.line(margin, footerY, pageWidth - margin, footerY);

  // Footer background
  doc.setFillColor(...COLORS.CREAM);
  doc.rect(0, footerY + 1, pageWidth, pageHeight - footerY - 1, "F");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.MUTED);
  doc.text(
    "This is a computer-generated receipt issued by NetLodge. No signature is required.",
    margin,
    footerY + 16,
  );

  const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@netlodge.com";
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://netlodge.vercel.app";
  doc.text(`Support: ${supportEmail}`, margin, footerY + 28);
  doc.text(`Website: ${siteUrl}`, margin, footerY + 40);

  doc.text(`Receipt ID: ${p.id}`, pageWidth - margin, footerY + 16, { align: "right" });
  doc.text("NetLodge Technologies", pageWidth - margin, footerY + 28, { align: "right" });
  doc.text("Lagos, Nigeria", pageWidth - margin, footerY + 40, { align: "right" });

  // ═══ SAVE ══════════════════════════════════════════════════════════
  doc.save(`netlodge-receipt-${p.reference}.pdf`);
}

// ─── Helper Functions ─────────────────────────────────────────────────

function drawTextLogo(doc: jsPDF, x: number, y: number, size: number): void {
  doc.setFillColor(...COLORS.PRIMARY);
  doc.roundedRect(x, y, size, size, 8, 8, "F");
  doc.setTextColor(...COLORS.WHITE);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(24);
  doc.text("N", x + size / 2 - 5, y + size / 2 + 8);
}

function drawDivider(doc: jsPDF, x1: number, y: number, x2: number): void {
  doc.setDrawColor(...COLORS.BORDER);
  doc.setLineWidth(0.5);
  doc.line(x1, y, x2, y);
}

function drawSectionLabel(doc: jsPDF, label: string, x: number, y: number): void {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.MUTED);
  doc.text(label, x, y);
}

function drawDetailRow(
  doc: jsPDF,
  label: string,
  value: string,
  leftX: number,
  rightX: number,
  y: number,
): void {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.MUTED);
  doc.text(label, leftX, y);
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.ESPRESSO);
  doc.text(value, rightX, y, { align: "right" });
}

function getStatusColors(status: string): {
  fg: [number, number, number];
  bg: [number, number, number];
} {
  if (status === "successful" || status === "confirmed") {
    return { fg: COLORS.SUCCESS, bg: COLORS.SUCCESS_BG };
  }
  if (status === "failed") {
    return { fg: COLORS.DANGER, bg: COLORS.DANGER_BG };
  }
  return { fg: COLORS.WARNING, bg: COLORS.WARNING_BG };
}
