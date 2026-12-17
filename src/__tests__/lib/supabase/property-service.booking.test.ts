import { afterEach, describe, expect, it, vi } from "vitest";
import { createBooking, getBookingPricing } from "@/lib/supabase/property-service";

const bookingId = "b3b5a6e0-1e89-4f6b-a11a-9a4e0e2e6d71";
const unitId = "6de145df-a983-4c5c-b6ef-11eaf84d4628";
const propertyId = "a1000000-0000-4000-8000-000000000001";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createBooking", () => {
  it("sends the authenticated booking payload and stable idempotency key", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { booking_id: bookingId } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createBooking({
      unitId,
      propertyId,
      checkIn: "2027-02-01",
      checkOut: "2028-02-01",
      rentalPeriod: "annual",
      idempotencyKey: "booking-intent-123",
    });

    expect(result).toEqual({ data: { bookingId }, error: null });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/student/bookings");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).get("Idempotency-Key")).toBe("booking-intent-123");
    expect(JSON.parse(String(init.body))).toEqual({
      unit_id: unitId,
      property_id: propertyId,
      check_in: "2027-02-01",
      check_out: "2028-02-01",
      rental_period: "annual",
    });
  });

  it("does not report success when the API omits booking_id", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { status: "pending_payment" } }),
    }));

    const result = await createBooking({
      unitId,
      propertyId,
      checkIn: "2027-02-01",
      checkOut: "2028-02-01",
      rentalPeriod: "annual",
    });

    expect(result.data).toBeNull();
    expect(result.error).toMatch(/incomplete confirmation/i);
  });

  it("returns a useful server error instead of masking a rejected booking", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: { code: "internal_error", message: "Booking service unavailable" } }),
    }));

    const result = await createBooking({
      unitId,
      propertyId,
      checkIn: "2027-02-01",
      checkOut: "2028-02-01",
      rentalPeriod: "annual",
    });

    expect(result.data).toBeNull();
    expect(result.error).toBe("We could not complete the booking. Please refresh and try again.");
  });

  it("preserves an idempotency key when the network rejects", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("connection reset"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createBooking({
      unitId,
      propertyId,
      checkIn: "2027-02-01",
      checkOut: "2028-02-01",
      rentalPeriod: "annual",
      idempotencyKey: "retry-this-intent",
    });

    expect(result.data).toBeNull();
    expect(result.error).toBe("We could not complete the booking. Please refresh and try again.");
    expect(result.error).not.toContain("connection reset");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Idempotency-Key")).toBe("retry-this-intent");
  });
});

describe("getBookingPricing", () => {
  it("requests pricing for the unit's selected rental period", async () => {
    const pricing = {
      baseRentKobo: 2600000000,
      additionalChargesKobo: 0,
      cautionDepositKobo: 100000,
      commissionRatePct: 10,
      commissionKobo: 260000000,
      serviceFeeRatePct: 5.5,
      serviceFeeKobo: 143000000,
      legalFeeRatePct: 0,
      legalFeeKobo: 0,
      totalKobo: 3000000000,
      periodDays: 183,
      rentalPeriod: "biannual",
      isRenewal: false,
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: pricing }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getBookingPricing({ unitId, rentalPeriod: "biannual" });

    expect(result).toEqual({ data: pricing, error: null });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("unit_id=" + unitId);
    expect(url).toContain("rental_period=biannual");
    expect(init.credentials).toBe("include");
  });
});
