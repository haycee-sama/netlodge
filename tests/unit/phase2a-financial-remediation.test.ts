/**
 * Phase 2A Tests — Paystack fee calculation with CORRECT official pricing.
 *
 * Official Paystack Nigeria pricing (verified 2026-11-04 from paystack.com/pricing):
 *   Local cards:        1.5% + ₦100, capped at ₦2,000. ₦100 waived for ≤ ₦2,500.
 *   International cards: 3.9% + ₦100, no cap.
 *   Bank transfers:     Flat fee only. ≤₦5,000→₦10; ₦5,001-₦50,000→₦25; >₦50,000→₦50.
 *   USSD:               1.5% + ₦100, capped at ₦2,000. ₦100 waived for ≤ ₦2,500.
 *   Mobile money/Apple Pay/bank/EFT: Not published → 0 estimate.
 */
import { describe, it, expect } from "vitest";
import {
  calculatePaystackFee,
  classifyPaymentMethod,
  estimatePaystackFeeAtInitiation,
  namesMatch,
  FEE_SCHEDULE_VERSION,
  type PaystackPaymentMethod,
} from "@/lib/paystack/server";

describe("calculatePaystackFee", () => {
  // Local card: 1.5% + ₦100, capped at ₦2,000, ₦100 waived for ≤ ₦2,500

  it("local card: small txn ≤₦2,500 — ₦100 waived", () => {
    // ₦2,000 = 200,000 kobo → 1.5% = 3,000 kobo = ₦30. No flat fee (≤₦2,500).
    const r = calculatePaystackFee(200_000, "card-local");
    expect(r.feeKobo).toBe(3_000);
    expect(r.flatFeeKobo).toBe(0);
    expect(r.ratePct).toBe(1.5);
    expect(r.capped).toBe(false);
  });

  it("local card: txn >₦2,500 — ₦100 flat fee applies", () => {
    // ₦50,000 = 5,000,000 kobo → 1.5% = 75,000 + ₦100 (10,000) = 85,000 kobo = ₦850
    const r = calculatePaystackFee(5_000_000, "card-local");
    expect(r.feeKobo).toBe(85_000);
    expect(r.flatFeeKobo).toBe(10_000);
    expect(r.capped).toBe(false);
  });

  it("local card: large txn hits ₦2,000 cap", () => {
    // ₦500,000 = 50,000,000 → 1.5% = 750,000 + 10,000 = 760,000 → capped at 200,000
    const r = calculatePaystackFee(50_000_000, "card-local");
    expect(r.feeKobo).toBe(200_000);
    expect(r.capped).toBe(true);
  });

  it("local card: exactly ₦2,500 — waived (boundary)", () => {
    // ₦2,500 = 250,000 kobo → 1.5% = 3,750. Flat fee waived (≤ threshold).
    const r = calculatePaystackFee(250_000, "card-local");
    expect(r.feeKobo).toBe(3_750);
    expect(r.flatFeeKobo).toBe(0);
  });

  it("local card: ₦2,501 — flat fee applies (just above threshold)", () => {
    // ₦2,501 = 250,100 → 1.5% = 3,751 + 10,000 = 13,751
    const r = calculatePaystackFee(250_100, "card-local");
    expect(r.feeKobo).toBe(13_751);
    expect(r.flatFeeKobo).toBe(10_000);
  });

  // International card: 3.9% + ₦100, no cap

  it("international card: 3.9% + ₦100, no cap", () => {
    // ₦500,000 → 3.9% = 1,950,000 + 10,000 = 1,960,000 kobo = ₦19,600
    const r = calculatePaystackFee(50_000_000, "card-international");
    expect(r.feeKobo).toBe(1_960_000);
    expect(r.ratePct).toBe(3.9);
    expect(r.flatFeeKobo).toBe(10_000);
    expect(r.capped).toBe(false);
  });

  // Bank transfer: flat fee only

  it("bank transfer: ≤₦5,000 → ₦10", () => {
    const r = calculatePaystackFee(300_000, "bank_transfer"); // ₦3,000
    expect(r.feeKobo).toBe(1_000); // ₦10
    expect(r.ratePct).toBe(0);
  });

  it("bank transfer: ₦5,001-₦50,000 → ₦25", () => {
    const r = calculatePaystackFee(3_000_000, "bank_transfer"); // ₦30,000
    expect(r.feeKobo).toBe(2_500); // ₦25
  });

  it("bank transfer: >₦50,000 → ₦50", () => {
    const r = calculatePaystackFee(50_000_000, "bank_transfer"); // ₦500,000
    expect(r.feeKobo).toBe(5_000); // ₦50
  });

  // USSD: same as local card

  it("ussd: same as local card (1.5% + ₦100, cap ₦2,000)", () => {
    const r = calculatePaystackFee(5_000_000, "ussd");
    expect(r.feeKobo).toBe(85_000);
    expect(r.flatFeeKobo).toBe(10_000);
  });

  it("ussd: small txn ≤₦2,500 — waived", () => {
    const r = calculatePaystackFee(200_000, "ussd");
    expect(r.feeKobo).toBe(3_000);
    expect(r.flatFeeKobo).toBe(0);
  });

  // Unpublished channels: 0 estimate

  it("mobile money: not published → 0 estimate", () => {
    const r = calculatePaystackFee(5_000_000, "mobile_money");
    expect(r.feeKobo).toBe(0);
  });

  it("apple pay: not published → 0 estimate", () => {
    const r = calculatePaystackFee(5_000_000, "apple_pay");
    expect(r.feeKobo).toBe(0);
  });

  it("bank: not published → 0 estimate", () => {
    const r = calculatePaystackFee(5_000_000, "bank");
    expect(r.feeKobo).toBe(0);
  });

  it("eft: not published → 0 estimate", () => {
    const r = calculatePaystackFee(5_000_000, "eft");
    expect(r.feeKobo).toBe(0);
  });

  // Zero amount

  it("zero amount: zero fee", () => {
    const r = calculatePaystackFee(0, "card-local");
    expect(r.feeKobo).toBe(0);
  });

  // Old 2.35% comparison

  it("old hardcoded 2.35% is no longer used", () => {
    const newFee = calculatePaystackFee(50_000_000, "card-local").feeKobo;
    const oldFeeWouldHaveBeen = Math.round(50_000_000 * 0.0235);
    expect(newFee).toBe(200_000); // capped
    expect(oldFeeWouldHaveBeen).toBe(1_175_000);
    expect(newFee).toBeLessThan(oldFeeWouldHaveBeen);
  });
});

describe("estimatePaystackFeeAtInitiation", () => {
  it("uses local-card rate as default estimate", () => {
    const r = estimatePaystackFeeAtInitiation(50_000_000);
    expect(r.method).toBe("card-local");
    expect(r.feeKobo).toBe(200_000); // capped
  });
});

describe("classifyPaymentMethod", () => {
  it("NG card → local", () => { expect(classifyPaymentMethod("card", "NG")).toBe("card-local"); });
  it("US card → international", () => { expect(classifyPaymentMethod("card", "US")).toBe("card-international"); });
  it("bank_transfer", () => { expect(classifyPaymentMethod("bank_transfer")).toBe("bank_transfer"); });
  it("ussd", () => { expect(classifyPaymentMethod("ussd")).toBe("ussd"); });
  it("apple_pay", () => { expect(classifyPaymentMethod("apple_pay")).toBe("apple_pay"); });
  it("defaults unknown to local card", () => { expect(classifyPaymentMethod("unknown")).toBe("card-local"); });
  it("case-insensitive", () => { expect(classifyPaymentMethod("CARD", "ng")).toBe("card-local"); });
});

describe("namesMatch", () => {
  it("exact match", () => { expect(namesMatch("John Smith", "John Smith")).toBe(true); });
  it("case-insensitive", () => { expect(namesMatch("JOHN SMITH", "john smith")).toBe(true); });
  it("all-caps Paystack style matches profile case", () => { expect(namesMatch("SMITH JOHN DOE", "John Smith")).toBe(true); });
  it("extra middle name matches", () => { expect(namesMatch("SMITH JOHN MICHAEL DOE", "John Smith")).toBe(true); });
  it("different names do not match", () => { expect(namesMatch("Ada Okafor", "John Smith")).toBe(false); });
  it("partial overlap does not match", () => { expect(namesMatch("John Doe", "John Smith")).toBe(false); });
  it("empty does not match", () => { expect(namesMatch("", "John")).toBe(false); });
  it("Paystack test name", () => { expect(namesMatch("Sparkle Bright", "Sparkle Bright")).toBe(true); });
});

describe("FEE_SCHEDULE_VERSION", () => {
  it("follows paystack-ng-YYYY-MM format", () => {
    expect(FEE_SCHEDULE_VERSION).toMatch(/^paystack-ng-\d{4}-\d{2}$/);
  });
});
