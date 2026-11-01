"use client";

import { jsPDF } from "jspdf";
import type { PaymentWithBooking } from "@/lib/supabase/payment-service";
import { formatNgn, formatDateTime, formatDate } from "@/lib/utils/format";

/**
 * NetLodge Official Payment Receipt — Professional Financial Document
 *
 * FINANCIAL MODEL:
 * - amount_kobo: what the customer paid (their total charge)
 * - fee_kobo: Paystack's processing fee (deducted from merchant settlement)
 * - net_kobo: what the merchant receives (amount - fee)
 *
 * For STUDENT receipts: show only amount_kobo (what they paid).
 *   Gateway fee and net are merchant concerns — not shown to customers.
 * For LANDLORD receipts: show amount, gateway fee deduction, net settlement.
 *
 * The booking table has: base_rent_kobo, additional_charges_kobo,
 * caution_deposit_kobo, service_fee_kobo, total_kobo. However, the
 * PaymentWithBooking type only joins bookings.reference and
 * bookings.properties.name. The full breakdown isn't available
 * client-side without an additional query. So the receipt shows
 * the total amount paid and references the booking for the breakdown.
 */

interface ReceiptOptions {
  recipientLabel?: "student" | "landlord";
  recipientName?: string;
  recipientEmail?: string;
}

// ─── Brand Colors (RGB) ──────────────────────────────────────────────
const C = {
  PRIMARY: [16, 122, 87] as [number, number, number],
  CREAM: [250, 248, 245] as [number, number, number],
  ESPRESSO: [26, 26, 26] as [number, number, number],
  MUTED: [107, 114, 128] as [number, number, number],
  BORDER: [229, 231, 235] as [number, number, number],
  WHITE: [255, 255, 255] as [number, number, number],
  SUCCESS: [21, 128, 61] as [number, number, number],
  SUCCESS_BG: [220, 252, 231] as [number, number, number],
  WARNING: [180, 83, 9] as [number, number, number],
  WARNING_BG: [254, 243, 199] as [number, number, number],
  DANGER: [185, 28, 28] as [number, number, number],
  DANGER_BG: [254, 226, 226] as [number, number, number],
  AMBER: [212, 160, 85] as [number, number, number],
};

// ─── Logo Loading ─────────────────────────────────────────────────────
async function loadLogoPng(): Promise<string | null> {
  try {
    const res = await fetch("/netlodge-mark.svg");
    const svgText = await res.text();
    const img = new Image();
    const blob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    return new Promise((resolve) => {
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext("2d");
        if (!ctx) { URL.revokeObjectURL(url); resolve(null); return; }
        ctx.drawImage(img, 0, 0, 128, 128);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  } catch { return null; }
}

// ─── Public API ───────────────────────────────────────────────────────
export async function downloadPaymentReceiptPdf(
  p: PaymentWithBooking,
  opts: ReceiptOptions = {},
): Promise<void> {
  const logo = await loadLogoPng();
  generateReceipt(p, opts, logo);
}

// ─── Receipt Generation ──────────────────────────────────────────────
function generateReceipt(p: PaymentWithBooking, opts: ReceiptOptions, logo: string | null): void {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 42; // margin
  const CW = W - M * 2; // content width
  let y = 0;
  const isStudent = opts.recipientLabel !== "landlord";

  // ═══════════════════════════════════════════════════════════════════
  // HEADER — compact, balanced
  // ═══════════════════════════════════════════════════════════════════
  doc.setFillColor(...C.CREAM);
  doc.rect(0, 0, W, 80, "F");

  // Logo (left)
  const logoSize = 36;
  const lx = M, ly = 18;
  if (logo) {
    try { doc.addImage(logo, "PNG", lx, ly, logoSize, logoSize); }
    catch { drawFallbackLogo(doc, lx, ly, logoSize); }
  } else {
    drawFallbackLogo(doc, lx, ly, logoSize);
  }

  // Wordmark (left, next to logo)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...C.ESPRESSO);
  const wx = lx + logoSize + 8;
  doc.text("Net", wx, ly + 18);
  doc.setTextColor(...C.PRIMARY);
  doc.text("Lodge", wx + doc.getTextWidth("Net"), ly + 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...C.MUTED);
  doc.text("Verified student accommodation", wx, ly + 30);

  // Title (right)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...C.PRIMARY);
  doc.text("PAYMENT RECEIPT", W - M, ly + 18, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...C.MUTED);
  doc.text(`Receipt: ${p.reference}`, W - M, ly + 30, { align: "right" });
  doc.text(formatDateTime(new Date().toISOString()), W - M, ly + 42, { align: "right" });

  y = 92;

  // ═══════════════════════════════════════════════════════════════════
  // STATUS BADGE + AMOUNT (combined — saves vertical space)
  // ═══════════════════════════════════════════════════════════════════
  const sc = getStatusColors(p.status);
  const statusLabel = p.status === "successful" ? "PAYMENT CONFIRMED" : p.status.toUpperCase();

  // Badge
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  const bw = doc.getTextWidth(statusLabel) + 20;
  doc.setFillColor(...sc.bg);
  doc.roundedRect(M, y, bw, 18, 3, 3, "F");
  doc.setTextColor(...sc.fg);
  doc.text(statusLabel, M + 10, y + 12);

  // Amount (right of badge)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...C.MUTED);
  doc.text("AMOUNT PAID", W - M, y, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(...C.PRIMARY);
  doc.text(formatNgn(p.amount_kobo), W - M, y + 18, { align: "right" });

  // Payment date (below amount)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...C.MUTED);
  doc.text(`Paid on ${formatDateTime(p.initiated_at)}`, W - M, y + 30, { align: "right" });

  y += 48;

  // ═══════════════════════════════════════════════════════════════════
  // DIVIDER
  // ═══════════════════════════════════════════════════════════════════
  line(doc, M, y, W - M);
  y += 16;

  // ═══════════════════════════════════════════════════════════════════
  // TWO-COLUMN: CUSTOMER + TRANSACTION
  // ═══════════════════════════════════════════════════════════════════
  const colW = (CW - 24) / 2;
  const leftX = M;
  const rightX = M + colW + 24;

  // LEFT: Customer
  label(doc, "CUSTOMER", leftX, y);
  y += 12;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...C.ESPRESSO);
  doc.text(opts.recipientName ?? "—", leftX, y);
  y += 12;
  if (opts.recipientEmail) {
    doc.setFontSize(8);
    doc.setTextColor(...C.MUTED);
    doc.text(opts.recipientEmail, leftX, y);
    y += 12;
  }
  doc.setFontSize(8);
  doc.setTextColor(...C.MUTED);
  doc.text(isStudent ? "Student account" : "Landlord account", leftX, y);

  // RIGHT: Transaction
  let yr = y - (opts.recipientEmail ? 24 : 12) - 12;
  label(doc, "TRANSACTION", rightX, yr);
  yr += 12;

  const txRows: [string, string][] = [
    ["Reference", p.reference],
    ["Channel", p.channel.toUpperCase()],
  ];
  if (p.gateway_reference && p.gateway_reference !== p.reference) {
    txRows.push(["Paystack Ref", p.gateway_reference]);
  }
  if (p.confirmed_at) {
    txRows.push(["Confirmed", formatDateTime(p.confirmed_at)]);
  }

  for (const [l, v] of txRows) {
    kvRow(doc, l, v, rightX, W - M, yr);
    yr += 13;
  }

  y = Math.max(y, yr) + 14;

  // ═══════════════════════════════════════════════════════════════════
  // DIVIDER
  // ═══════════════════════════════════════════════════════════════════
  line(doc, M, y, W - M);
  y += 16;

  // ═══════════════════════════════════════════════════════════════════
  // BOOKING INFORMATION
  // ═══════════════════════════════════════════════════════════════════
  const b = p.bookings;
  if (b) {
    label(doc, "BOOKING INFORMATION", M, y);
    y += 12;

    const bookingRows: [string, string][] = [
      ["Booking Reference", b.reference],
      ["Property", b.properties?.name ?? "—"],
    ];
    // @ts-expect-error — check_in may exist on the booking join
    if (b.check_in) bookingRows.push(["Check-in", formatDate(b.check_in)]);
    // @ts-expect-error — check_out may exist on the booking join
    if (b.check_out) bookingRows.push(["Check-out", formatDate(b.check_out)]);

    for (const [l, v] of bookingRows) {
      kvRow(doc, l, String(v), M, W - M, y);
      y += 13;
    }
    y += 6;
  }

  // ═══════════════════════════════════════════════════════════════════
  // PAYMENT BREAKDOWN — different for student vs landlord
  // ═══════════════════════════════════════════════════════════════════
  label(doc, "PAYMENT BREAKDOWN", M, y);
  y += 8;

  if (isStudent) {
    // STUDENT: Show what they paid. The booking breakdown (rent + deposit +
    // service fee) is stored on the bookings table, but the PaymentWithBooking
    // join doesn't include those columns. Show the total amount with a note.
    y = drawBreakdownBox(doc, M, y, CW, [
      { label: "Total Amount Paid", value: formatNgn(p.amount_kobo), bold: true, color: C.PRIMARY, size: 13 },
    ]);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...C.MUTED);
    const noteLines = doc.splitTextToSize(
      "This payment covers rent, caution deposit, service charge and applicable fees as detailed in your booking terms.",
      CW - 16,
    );
    doc.text(noteLines, M + 8, y);
    y += noteLines.length * 10 + 6;

  } else {
    // LANDLORD: Show settlement breakdown (amount, fee deduction, net)
    y = drawBreakdownBox(doc, M, y, CW, [
      { label: "Gross Amount", value: formatNgn(p.amount_kobo) },
      { label: "Processing Fee", value: `−${formatNgn(p.fee_kobo)}`, color: C.DANGER },
      { label: "Net Settlement", value: formatNgn(p.net_kobo), color: C.SUCCESS, bold: true },
    ]);
  }

  y += 8;

  // ═══════════════════════════════════════════════════════════════════
  // FAILURE REASON (if failed)
  // ═══════════════════════════════════════════════════════════════════
  if (p.failure_reason) {
    doc.setFillColor(...C.DANGER_BG);
    doc.roundedRect(M, y, CW, 36, 5, 5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...C.DANGER);
    doc.text("Failure Reason", M + 10, y + 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...C.ESPRESSO);
    const fl = doc.splitTextToSize(p.failure_reason, CW - 20);
    doc.text(fl, M + 10, y + 26);
    y += 46;
  }

  // ═══════════════════════════════════════════════════════════════════
  // VERIFICATION
  // ═══════════════════════════════════════════════════════════════════
  label(doc, "VERIFICATION", M, y);
  y += 12;

  kvRow(doc, "Payment Provider", "Paystack", M, W - M, y);
  y += 13;
  kvRow(doc, "Backend Verified", p.confirmed_by_backend ? "Yes — confirmed by server" : "Pending", M, W - M, y);
  y += 13;
  kvRow(doc, "Currency", "Nigerian Naira (₦)", M, W - M, y);
  y += 16;

  // ═══════════════════════════════════════════════════════════════════
  // FOOTER
  // ═══════════════════════════════════════════════════════════════════
  const fy = H - 56;
  doc.setFillColor(...C.CREAM);
  doc.rect(0, fy, W, H - fy, "F");
  line(doc, M, fy, W - M);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...C.MUTED);

  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@netlodge.com";
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://netlodge.vercel.app";

  doc.text("This receipt is computer-generated and requires no signature.", M, fy + 14);
  doc.text(`Support: ${email}`, M, fy + 26);
  doc.text(`Website: ${site}`, M, fy + 38);

  doc.text("NetLodge Technologies", W - M, fy + 14, { align: "right" });
  doc.text("Lagos, Nigeria", W - M, fy + 26, { align: "right" });
  doc.text(`Generated ${formatDateTime(new Date().toISOString())}`, W - M, fy + 38, { align: "right" });

  // ═══════════════════════════════════════════════════════════════════
  doc.save(`netlodge-receipt-${p.reference}.pdf`);
}

// ─── Helpers ──────────────────────────────────────────────────────────

function drawFallbackLogo(doc: jsPDF, x: number, y: number, s: number): void {
  doc.setFillColor(...C.PRIMARY);
  doc.roundedRect(x, y, s, s, 6, 6, "F");
  doc.setTextColor(...C.WHITE);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("N", x + s / 2 - 4, y + s / 2 + 6);
}

function line(doc: jsPDF, x1: number, y: number, x2: number): void {
  doc.setDrawColor(...C.BORDER);
  doc.setLineWidth(0.5);
  doc.line(x1, y, x2, y);
}

function label(doc: jsPDF, text: string, x: number, y: number): void {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...C.MUTED);
  doc.text(text, x, y);
}

function kvRow(doc: jsPDF, l: string, v: string, lx: number, rx: number, y: number): void {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...C.MUTED);
  doc.text(l, lx, y);
  doc.setFontSize(9.5);
  doc.setTextColor(...C.ESPRESSO);
  // Handle long values — truncate if too long
  const maxW = rx - lx - 80;
  let displayVal = v;
  if (doc.getTextWidth(v) > maxW) {
    while (doc.getTextWidth(displayVal + "…") > maxW && displayVal.length > 4) {
      displayVal = displayVal.slice(0, -1);
    }
    displayVal += "…";
  }
  doc.text(displayVal, rx, y, { align: "right" });
}

interface BreakdownRow {
  label: string;
  value: string;
  bold?: boolean;
  color?: [number, number, number];
  size?: number;
}

function drawBreakdownBox(doc: jsPDF, x: number, y: number, w: number, rows: BreakdownRow[]): number {
  const rowH = 18;
  const padding = 16;
  const boxH = rows.length * rowH + padding * 2;

  doc.setFillColor(...C.CREAM);
  doc.roundedRect(x, y, w, boxH, 6, 6, "F");

  let by = y + padding + 4;
  for (const r of rows) {
    doc.setFont("helvetica", r.bold ? "bold" : "normal");
    doc.setFontSize(r.size ?? 9.5);
    doc.setTextColor(...(r.color ?? C.MUTED));
    doc.text(r.label, x + padding, by);
    doc.setTextColor(...(r.color ?? C.ESPRESSO));
    doc.setFontSize(r.size ?? 9.5);
    doc.text(r.value, x + w - padding, by, { align: "right" });
    by += rowH;
  }

  return y + boxH;
}

function getStatusColors(status: string): { fg: [number, number, number]; bg: [number, number, number] } {
  if (status === "successful" || status === "confirmed") return { fg: C.SUCCESS, bg: C.SUCCESS_BG };
  if (status === "failed") return { fg: C.DANGER, bg: C.DANGER_BG };
  return { fg: C.WARNING, bg: C.WARNING_BG };
}
