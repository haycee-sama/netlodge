import { describe, expect, it } from "vitest";
import { getPaymentCallbackUrl } from "@/lib/paystack/callback-url";

const bookingId = "b3b5a6e0-1e89-4f6b-a11a-9a4e0e2e6d71";

describe("getPaymentCallbackUrl", () => {
  it("returns Preview payments to the exact Preview deployment", () => {
    expect(getPaymentCallbackUrl(
      "https://netlodge-preview.vercel.app/api/v1/student/bookings/123/payment",
      bookingId,
      {
        VERCEL_ENV: "preview",
        VERCEL_URL: "netlodge-git-feature-preview.vercel.app",
        NEXT_PUBLIC_SITE_URL: "https://netlodge.com",
      },
    )).toBe(`https://netlodge-git-feature-preview.vercel.app/student/bookings/${bookingId}/payment/callback`);
  });

  it("uses the configured canonical origin in Production", () => {
    expect(getPaymentCallbackUrl(
      "https://netlodge.vercel.app/api/v1/student/bookings/123/payment",
      bookingId,
      {
        VERCEL_ENV: "production",
        VERCEL_URL: "netlodge.vercel.app",
        NEXT_PUBLIC_SITE_URL: "https://www.netlodge.com/",
      },
    )).toBe(`https://www.netlodge.com/student/bookings/${bookingId}/payment/callback`);
  });

  it("falls back to the incoming origin during local development", () => {
    expect(getPaymentCallbackUrl(
      "http://localhost:3000/api/v1/student/bookings/123/payment",
      bookingId,
      {},
    )).toBe(`http://localhost:3000/student/bookings/${bookingId}/payment/callback`);
  });
});
