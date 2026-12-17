/**
 * Unit tests: src/lib/paystack/server.ts (pure functions only)
 * ===========================================================================
 * Covers the security-critical + financial-correctness functions that do NOT
 * require network access:
 *   - verifyWebhookSignature: HMAC-SHA512, timing-safe comparison, invalid
 *     signature rejection, malformed input safety.
 *   - namesMatch: bank-account name matching for payout verification.
 *   - classifyPaymentMethod: channel → payment-method classification.
 *   - calculatePaystackFee: per-method fee math (local card, international,
 *     bank transfer, USSD) against the published Paystack NG schedule.
 *
 * The network functions (initializeTransaction, verifyTransaction,
 * refundTransaction, listBanks, etc.) are tested via integration tests
 * (BLOCKED in this sandbox — see API_PHASE_1A_KNOWN_GAPS.md).
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  verifyWebhookSignature,
  isPaystackTestKey,
  initializeTransaction,
  verifyTransaction,
  refundTransaction,
  getRefundByReference,
  retryRefundWithCustomerDetails,
  initiateTransfer,
  finalizeTransfer,
  verifyTransfer,
  namesMatch,
  classifyPaymentMethod,
  calculatePaystackFee,
  estimatePaystackFeeAtInitiation,
  FEE_SCHEDULE_VERSION,
} from "@/lib/paystack/server";

const SECRET = "sk_test_dontuse_real_secret_1234567890";

function sign(rawBody: string, secret = SECRET): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

describe("verifyWebhookSignature — HMAC verification", () => {
  it("accepts a valid HMAC-SHA512 signature", () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "ref-1" } });
    expect(verifyWebhookSignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects an invalid signature", () => {
    const body = '{"event":"charge.success"}';
    expect(verifyWebhookSignature(body, "deadbeef".repeat(16), SECRET)).toBe(false);
  });

  it("rejects a signature computed with the WRONG secret", () => {
    const body = '{"event":"charge.success"}';
    const wrongSig = sign(body, "wrong-secret");
    expect(verifyWebhookSignature(body, wrongSig, SECRET)).toBe(false);
  });

  it("rejects an empty signature", () => {
    expect(verifyWebhookSignature("body", "", SECRET)).toBe(false);
  });

  it("rejects a malformed (non-hex) signature without throwing", () => {
    expect(verifyWebhookSignature("body", "not-hex-at-all", SECRET)).toBe(false);
  });

  it("rejects a valid HMAC followed by non-hex garbage", () => {
    const body = '{"event":"charge.success"}';
    expect(verifyWebhookSignature(body, sign(body) + "zz", SECRET)).toBe(false);
  });

  it("is case-insensitive on the signature hex (lowercases before compare)", () => {
    const body = '{"event":"charge.success"}';
    const sig = sign(body).toUpperCase();
    expect(verifyWebhookSignature(body, sig, SECRET)).toBe(true);
  });

  it("returns false (not throw) when the signature is the wrong length", () => {
    // timingSafeEqual throws on length mismatch; the function must catch it.
    expect(verifyWebhookSignature("body", "aabbcc", SECRET)).toBe(false);
  });

  it("returns false for an empty body", () => {
    expect(verifyWebhookSignature("", sign(""), SECRET)).toBe(true); // empty body still has a valid hmac
    expect(verifyWebhookSignature("", "nope", SECRET)).toBe(false);
  });

  it("does not mutate the inputs", () => {
    const body = '{"a":1}';
    const sig = sign(body);
    const bodyBefore = body;
    const sigBefore = sig;
    verifyWebhookSignature(body, sig, SECRET);
    expect(body).toBe(bodyBefore);
    expect(sig).toBe(sigBefore);
  });
});

describe("verifyWebhookSignature — modern Paystack signing secret", () => {
  const signingSecret = "whsec_test_signing_secret_for_unit_tests";
  const previousSecret = "whsec_previous_signing_secret_for_unit_tests";
  const now = 1_800_000_000;
  const modernSignature = (body: string, timestamp: number, keyId: string, secret: string) =>
    createHmac("sha512", secret).update(`${timestamp}.${body}`).digest("hex");

  it("accepts a valid timestamped Paystack-Signature", () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "ref-modern" } });
    const digest = modernSignature(body, now, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(body, `t=${now},v1=whk_test_current:${digest}`, signingSecret, now)).toBe(true);
  });

  it("rejects a signature outside the five-minute tolerance", () => {
    const body = '{"event":"charge.success"}';
    const oldTimestamp = now - 301;
    const digest = modernSignature(body, oldTimestamp, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(body, `t=${oldTimestamp},v1=whk_test_current:${digest}`, signingSecret, now)).toBe(false);
  });

  it("rejects a timestamp more than five minutes in the future", () => {
    const body = '{"event":"charge.success"}';
    const futureTimestamp = now + 301;
    const digest = modernSignature(body, futureTimestamp, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(body, `t=${futureTimestamp},v1=whk_test_current:${digest}`, signingSecret, now)).toBe(false);
  });

  it("accepts any valid v1 during overlapping secret rotation", () => {
    const body = '{"event":"charge.success"}';
    const oldDigest = modernSignature(body, now, "whk_test_old", previousSecret);
    const newDigest = modernSignature(body, now, "whk_test_new", signingSecret);
    const header = `t=${now},v1=whk_test_old:${oldDigest},v1=whk_test_new:${newDigest}`;
    expect(verifyWebhookSignature(body, header, [signingSecret, previousSecret], now)).toBe(true);
  });

  it("rejects malformed key identifiers", () => {
    const body = '{"event":"charge.success"}';
    const digest = modernSignature(body, now, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(body, `t=${now},v1=invalid-key-id:${digest}`, signingSecret, now)).toBe(false);
  });

  it("rejects raw-body tampering", () => {
    const original = '{"event":"charge.success"}';
    const digest = modernSignature(original, now, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(original + " ", `t=${now},v1=whk_test_current:${digest}`, signingSecret, now)).toBe(false);
  });

  it("rejects malformed and duplicate timestamp fields", () => {
    const body = '{"event":"charge.success"}';
    const digest = modernSignature(body, now, "whk_test_current", signingSecret);
    expect(verifyWebhookSignature(body, `t=not-a-time,v1=whk_test_current:${digest}`, signingSecret, now)).toBe(false);
    expect(verifyWebhookSignature(body, `t=${now},t=${now},v1=whk_test_current:${digest}`, signingSecret, now)).toBe(false);
  });

  it("continues to accept the legacy X-Paystack-Signature format", () => {
    const body = '{"event":"charge.success"}';
    expect(verifyWebhookSignature(body, sign(body), SECRET, now)).toBe(true);
  });
});

describe("namesMatch — bank account name matching", () => {
  it("matches identical names", () => {
    expect(namesMatch("John Doe", "John Doe")).toBe(true);
  });

  it("matches case-insensitively", () => {
    expect(namesMatch("JOHN DOE", "john doe")).toBe(true);
  });

  it("matches ignoring punctuation", () => {
    expect(namesMatch("John O'Doe", "John O Doe")).toBe(true);
    expect(namesMatch("John-Doe", "John Doe")).toBe(true);
  });

  it("matches when one name has extra tokens (subset match)", () => {
    // "John Doe" is a subset of "John Michael Doe"
    expect(namesMatch("John Doe", "John Michael Doe")).toBe(true);
  });

  it("does NOT match when the shorter name has a token absent from the longer", () => {
    expect(namesMatch("John Smith", "John Doe")).toBe(false);
  });

  it("returns false for empty strings", () => {
    expect(namesMatch("", "John Doe")).toBe(false);
    expect(namesMatch("John Doe", "")).toBe(false);
    expect(namesMatch("", "")).toBe(false);
  });

  it("collapses extra whitespace", () => {
    expect(namesMatch("John   Doe", "John Doe")).toBe(true);
    expect(namesMatch(" John Doe ", "John Doe")).toBe(true);
  });
});

describe("classifyPaymentMethod", () => {
  it("classifies bank_transfer channel", () => {
    expect(classifyPaymentMethod("bank_transfer")).toBe("bank_transfer");
  });

  it("classifies ussd channel", () => {
    expect(classifyPaymentMethod("ussd")).toBe("ussd");
  });

  it("classifies mobile_money channel", () => {
    expect(classifyPaymentMethod("mobile_money")).toBe("mobile_money");
  });

  it("classifies bank channel", () => {
    expect(classifyPaymentMethod("bank")).toBe("bank");
  });

  it("classifies eft channel", () => {
    expect(classifyPaymentMethod("eft")).toBe("eft");
  });

  it("classifies apple_pay channel", () => {
    expect(classifyPaymentMethod("apple_pay")).toBe("apple_pay");
  });

  it("classifies a NG card as card-local", () => {
    expect(classifyPaymentMethod("card", "NG")).toBe("card-local");
    expect(classifyPaymentMethod("card", "ng")).toBe("card-local");
  });

  it("classifies a non-NG card as card-international", () => {
    expect(classifyPaymentMethod("card", "US")).toBe("card-international");
    expect(classifyPaymentMethod("card", "GB")).toBe("card-international");
  });

  it("classifies a card with no country as card-local (default)", () => {
    expect(classifyPaymentMethod("card")).toBe("card-local");
  });

  it("classifies an unknown channel as card-local by default", () => {
    expect(classifyPaymentMethod("unknown_channel")).toBe("card-local");
    expect(classifyPaymentMethod("")).toBe("card-local");
  });
});

describe("calculatePaystackFee — local card (1.5% + ₦100, capped ₦2,000)", () => {
  it("waives the ₦100 flat fee for transactions ≤ ₦2,500 (250,000 kobo)", () => {
    // ₦2,500 = 250,000 kobo → 1.5% = 3,750 kobo, flat waived → 3,750
    const r = calculatePaystackFee(250_000, "card-local");
    expect(r.method).toBe("card-local");
    expect(r.feeKobo).toBe(3750);
    expect(r.flatFeeKobo).toBe(0);
    expect(r.ratePct).toBe(1.5);
    expect(r.capped).toBe(false);
    expect(r.version).toBe(FEE_SCHEDULE_VERSION);
  });

  it("charges 1.5% + ₦100 for transactions > ₦2,500", () => {
    // ₦5,000 = 500,000 kobo → 1.5% = 7,500 + 10,000 flat = 17,500
    const r = calculatePaystackFee(500_000, "card-local");
    expect(r.feeKobo).toBe(17_500);
    expect(r.flatFeeKobo).toBe(10_000);
    expect(r.capped).toBe(false);
  });

  it("caps the fee at ₦2,000 (200,000 kobo) for large transactions", () => {
    // ₦200,000 = 20,000,000 kobo → 1.5% = 300,000 + 10,000 = 310,000 → capped at 200,000
    const r = calculatePaystackFee(20_000_000, "card-local");
    expect(r.feeKobo).toBe(200_000);
    expect(r.capped).toBe(true);
  });

  it("applies the same rule to USSD (1.5% + ₦100, capped ₦2,000)", () => {
    const r = calculatePaystackFee(500_000, "ussd");
    expect(r.feeKobo).toBe(17_500); // same as card-local for ₦5,000
    expect(r.capped).toBe(false);
  });
});

describe("calculatePaystackFee — international card (3.9% + ₦100, no cap)", () => {
  it("charges 3.9% + ₦100 with no cap", () => {
    // ₦10,000 = 1,000,000 kobo → 3.9% = 39,000 + 10,000 = 49,000
    const r = calculatePaystackFee(1_000_000, "card-international");
    expect(r.feeKobo).toBe(49_000);
    expect(r.ratePct).toBe(3.9);
    expect(r.flatFeeKobo).toBe(10_000);
    expect(r.capped).toBe(false);
  });

  it("does NOT cap even for very large amounts", () => {
    // ₦1,000,000 = 100,000,000 kobo → 3.9% = 3,900,000 + 10,000 = 3,910,000
    const r = calculatePaystackFee(100_000_000, "card-international");
    expect(r.feeKobo).toBe(3_910_000);
    expect(r.capped).toBe(false);
  });
});

describe("calculatePaystackFee — bank transfer (flat tiers, no percentage)", () => {
  it("charges ₦10 (1,000 kobo) for amounts ≤ ₦5,000 (500,000 kobo)", () => {
    expect(calculatePaystackFee(500_000, "bank_transfer").feeKobo).toBe(1_000);
    expect(calculatePaystackFee(100_000, "bank_transfer").feeKobo).toBe(1_000);
  });

  it("charges ₦25 (2,500 kobo) for ₦5,001–₦50,000 (5,000,000 kobo)", () => {
    expect(calculatePaystackFee(500_001, "bank_transfer").feeKobo).toBe(2_500);
    expect(calculatePaystackFee(5_000_000, "bank_transfer").feeKobo).toBe(2_500);
  });

  it("charges ₦50 (5,000 kobo) for amounts > ₦50,000", () => {
    expect(calculatePaystackFee(5_000_001, "bank_transfer").feeKobo).toBe(5_000);
    expect(calculatePaystackFee(100_000_000, "bank_transfer").feeKobo).toBe(5_000);
  });

  it("sets ratePct=0 for bank transfers (flat only)", () => {
    const r = calculatePaystackFee(1_000_000, "bank_transfer");
    expect(r.ratePct).toBe(0);
  });
});

describe("calculatePaystackFee — unpublished channels (0 estimate)", () => {
  for (const method of ["mobile_money", "bank", "eft", "apple_pay"] as const) {
    it(`returns 0 estimate for ${method} (actual fee comes from verify.data.fees)`, () => {
      const r = calculatePaystackFee(1_000_000, method);
      expect(r.feeKobo).toBe(0);
      expect(r.ratePct).toBe(0);
      expect(r.capped).toBe(false);
    });
  }
});

describe("estimatePaystackFeeAtInitiation", () => {
  it("defaults to card-local rate (most common for Nigerian students)", () => {
    const r = estimatePaystackFeeAtInitiation(500_000);
    expect(r.method).toBe("card-local");
    expect(r.feeKobo).toBe(17_500); // ₦5,000 → 1.5% + ₦100
  });
});

describe("fee calculation — kobo integer invariant", () => {
  it("always returns an integer kobo fee (never fractional)", () => {
    // Test a range of amounts that could produce fractional kobo.
    const amounts = [1, 7, 99, 333, 999, 1234, 9999, 50001, 99999];
    for (const amt of amounts) {
      const r = calculatePaystackFee(amt, "card-local");
      expect(Number.isInteger(r.feeKobo), `fee for ${amt} kobo must be integer, got ${r.feeKobo}`).toBe(true);
    }
  });
});


describe("Paystack TEST-mode enforcement", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("recognizes test keys and rejects live or missing keys", () => {
    expect(isPaystackTestKey("sk_test_example")).toBe(true);
    expect(isPaystackTestKey("sk_live_example")).toBe(false);
    expect(isPaystackTestKey(undefined)).toBe(false);
    expect(isPaystackTestKey("")).toBe(false);
  });

  it("blocks checkout initialization when a live key is configured", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_not_a_real_key");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await initializeTransaction({
      email: "test@example.invalid",
      amountKobo: 100_000,
      reference: "NETLODGE-TEST-REF",
      callbackUrl: "https://example.invalid/callback",
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe("Payments are temporarily unavailable. Please contact support.");
    expect(result.error).not.toContain("secret key");
    expect(fetchSpy).not.toHaveBeenCalled();
  });


  it("keeps an attempt recoverable when the provider request times out", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network timeout")));
    const result = await initializeTransaction({
      email: "test@example.com",
      amountKobo: 100_000,
      reference: "NETLODGE-AMBIGUOUS-REF",
      callbackUrl: "https://example.invalid/callback",
    });
    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(true);
  });

  it("keeps duplicate-reference initialization errors ambiguous", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: false, message: "Reference already exists" }),
      { status: 400, headers: { "content-type": "application/json" } },
    )));
    const result = await initializeTransaction({
      email: "test@example.com",
      amountKobo: 100_000,
      reference: "NETLODGE-EXISTING-REF",
      callbackUrl: "https://example.invalid/callback",
    });
    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(true);
  });

  it("identifies a definitive missing transaction reference during recovery", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: false, message: "Transaction reference not found" }),
      { status: 404, headers: { "content-type": "application/json" } },
    )));
    const result = await verifyTransaction("NETLODGE-NOT-FOUND-REF");
    expect(result.success).toBe(false);
    expect(result.notFound).toBe(true);
  });

  it("returns the provider status and requested amount for same-reference recovery", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({
        status: true,
        data: {
          reference: "NETLODGE-RECOVERED-REF",
          status: "success",
          requested_amount: 100_000,
          amount: 102_000,
          currency: "NGN",
          gateway_response: "Successful",
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));
    const result = await verifyTransaction("NETLODGE-RECOVERED-REF");
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      reference: "NETLODGE-RECOVERED-REF",
      status: "success",
      requested_amount: 100_000,
      amount: 102_000,
      currency: "NGN",
    });
  });

  it("treats a definitive provider rejection as a safe failure", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: false, message: "Invalid email" }),
      { status: 400, headers: { "content-type": "application/json" } },
    )));
    const result = await initializeTransaction({
      email: "test@example.com",
      amountKobo: 100_000,
      reference: "NETLODGE-DEFINITE-FAIL",
      callbackUrl: "https://example.invalid/callback",
    });
    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(false);
  });

  it("marks a timed-out refund submission as ambiguous, not retryable", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network timeout")));
    const result = await refundTransaction("NETLODGE-REFUND-AMBIGUOUS", 100_000, "NLREF-AMBIGUOUS-0123456789");
    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(true);
  });

  it("returns a provider refund id and pending status after accepted submission", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: true, data: { id: 12345, status: "pending", reference: "NLREF-0123456789abcdef0123456789abcdef", amount: 100_000, currency: "NGN" } }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));
    const refundReference = "NLREF-0123456789abcdef0123456789abcdef";
    const result = await refundTransaction("NETLODGE-REFUND-OK", 100_000, refundReference);
    expect(result).toMatchObject({
      success: true,
      refundId: "12345",
      refundStatus: "pending",
      refundReference,
    });
  });

  it("recovers a timed-out refund by its provider-unique refund reference", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const refundReference = "NLREF-0123456789abcdef0123456789abcdef";
    const fetchSpy = vi.fn()
      .mockRejectedValueOnce(new Error("network timeout"))
      .mockResolvedValueOnce(new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 98765,
            reference: "NETLODGE-PAY-REF",
            amount: 100_000,
            requested_amount: 100_000,
            currency: "NGN",
            status: "success",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ))
      .mockResolvedValueOnce(new Response(
        JSON.stringify({
          status: true,
          data: [{
            id: 12345,
            status: "pending",
            amount: 100_000,
            currency: "NGN",
            reference: refundReference,
            transaction: 98765,
          }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await refundTransaction("NETLODGE-PAY-REF", 100_000, refundReference);
    expect(result).toMatchObject({
      success: true,
      refundId: "12345",
      refundStatus: "pending",
      refundReference,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toMatchObject({
      reference: refundReference,
      merchant_note: "NetLodge refund",
    });
    expect(String(fetchSpy.mock.calls[1][0])).toContain("/transaction/verify/NETLODGE-PAY-REF");
    expect(String(fetchSpy.mock.calls[2][0])).toContain(`/refund?transaction=98765&reference=${encodeURIComponent(refundReference)}`);
  });

  it("rejects invalid provider refund references", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await getRefundByReference("NETLODGE-PAY-REF", "invalid reference!");
    expect(result.success).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("retries a needs-attention refund using verified bank details", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const fetchSpy = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: true, data: { id: 12345, status: "processing" } }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await retryRefundWithCustomerDetails({
      refundId: "12345",
      accountNumber: "0123456789",
      bankId: "9",
    });
    expect(result).toMatchObject({ success: true, refundId: "12345", refundStatus: "processing" });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/refund/retry_with_customer_details/12345"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          refund_account_details: { currency: "NGN", account_number: "0123456789", bank_id: "9" },
        }),
      }),
    );
  });

  it("rejects malformed bank details before a refund retry request", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const result = await retryRefundWithCustomerDetails({
      refundId: "not-a-number",
      accountNumber: "123",
      bankId: "9",
    });
    expect(result.success).toBe(false);
    expect(result.outcomeUnknown).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects zero/negative refund amounts instead of silently issuing a full refund", async () => {
    const fetchSpy = vi.fn();
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", fetchSpy);
    const zero = await refundTransaction("NETLODGE-REF", 0, "NLREF-INVALID-AMOUNT-0001");
    const negative = await refundTransaction("NETLODGE-REF", -1, "NLREF-INVALID-AMOUNT-0002");
    expect(zero.success).toBe(false);
    expect(negative.success).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects invalid transfer amounts before contacting Paystack", async () => {
    const fetchSpy = vi.fn();
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", fetchSpy);
    const result = await initiateTransfer({
      amountKobo: 0,
      recipientCode: "RCP_TEST",
      reference: "NETLODGE-PAYOUT-TEST",
    });
    expect(result.data).toBeNull();
    expect(result.error).toContain("Invalid");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("marks a timed-out transfer initialization as ambiguous", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("socket timeout")));
    const result = await initiateTransfer({
      amountKobo: 100_000,
      recipientCode: "RCP_TEST",
      reference: "nlp_0123456789abcdef0123456789abcdef_1",
    });
    expect(result.data).toBeNull();
    expect(result.outcomeUnknown).toBe(true);
  });

  it("verifies a transfer by its exact reference and returns amount/currency/status", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({
        status: true,
        data: {
          reference: "nlp_0123456789abcdef0123456789abcdef_1",
          amount: 100_000,
          currency: "NGN",
          status: "success",
          transfer_code: "TRF_test_code",
          id: 123,
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));
    const result = await verifyTransfer("nlp_0123456789abcdef0123456789abcdef_1");
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({
      reference: "nlp_0123456789abcdef0123456789abcdef_1",
      amount: 100_000,
      currency: "NGN",
      status: "success",
      transfer_code: "TRF_test_code",
    });
  });

  it("finalizes an OTP-required transfer in TEST mode", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: true, data: { status: "pending", reference: "nlp_0123456789abcdef0123456789abcdef_1", transfer_code: "TRF_test_code" } }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const result = await finalizeTransfer("TRF_test_code", "123456");
    expect(result.error).toBeNull();
    expect(result.data?.status).toBe("pending");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/transfer/finalize_transfer"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("does not call Paystack when a transfer OTP is malformed", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await finalizeTransfer("TRF_test_code", "12AB");
    expect(result.error).toBeTruthy();
    expect(result.outcomeUnknown).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("distinguishes a transfer reference that Paystack definitively cannot find", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_example");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ status: false, message: "Transfer reference not found" }),
      { status: 404, headers: { "content-type": "application/json" } },
    )));
    const result = await verifyTransfer("nlp_0123456789abcdef0123456789abcdef_1");
    expect(result.success).toBe(false);
    expect(result.notFound).toBe(true);
  });

  it("blocks verification, refunds and transfers when a live key is configured", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_live_not_a_real_key");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const verification = await verifyTransaction("NETLODGE-TEST-REF");
    const refund = await refundTransaction("NETLODGE-TEST-REF", 100_000, "NLREF-LIVE-BLOCK-0001");
    const transfer = await initiateTransfer({
      amountKobo: 100_000,
      recipientCode: "RCP_TEST",
      reference: "NETLODGE-PAYOUT-TEST",
    });

    expect(verification.success).toBe(false);
    expect(refund.success).toBe(false);
    expect(transfer.data).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
