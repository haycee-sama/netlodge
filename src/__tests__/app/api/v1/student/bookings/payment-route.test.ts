import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  enforceRateLimit: vi.fn(),
  createTypedClient: vi.fn(),
  serviceClient: vi.fn(),
  initializeTransaction: vi.fn(),
  verifyTransaction: vi.fn(),
  getPaymentCallbackUrl: vi.fn(),
}));

vi.mock("@/lib/auth/authorization", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock("@/lib/supabase/typed-server", () => ({ createTypedClient: mocks.createTypedClient }));
vi.mock("@/lib/api/service-client", () => ({ serviceClient: mocks.serviceClient }));
vi.mock("@/lib/paystack/server", () => ({
  initializeTransaction: mocks.initializeTransaction,
  verifyTransaction: mocks.verifyTransaction,
}));
vi.mock("@/lib/paystack/callback-url", () => ({ getPaymentCallbackUrl: mocks.getPaymentCallbackUrl }));

import { POST } from "@/app/api/v1/student/bookings/[id]/payment/route";

const bookingId = "11111111-1111-4111-8111-111111111111";
const attemptId = "22222222-2222-4222-8222-222222222222";
const reference = "NL-PAY-AMBIGUOUS-TEST";

function queryBuilder(result: unknown = { error: null }) {
  const query: any = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    update: vi.fn(() => query),
    insert: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  return query;
}

function setup(existingStatus = "initialized") {
  mocks.requirePermission.mockResolvedValue({ profileId: "student-profile-1" });
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.createTypedClient.mockResolvedValue({
    rpc: vi.fn(async (name: string) => name === "create_payment_attempt"
      ? { data: [{ attempt_id: attemptId, reference, amount_kobo: 250000, student_email: "student@example.test" }], error: null }
      : { data: null, error: null }),
  });

  const existingAttemptQuery = queryBuilder({
    data: { status: existingStatus, paystack_authorization_url: null },
    error: null,
  });
  const bookingQuery = queryBuilder({
    data: { status: "pending_payment", hold_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() },
    error: null,
  });
  const settledAttemptQuery = queryBuilder({
    data: { status: "success", reconciliation_status: "ok" },
    error: null,
  });
  const updateQuery = queryBuilder({ error: null });
  const auditQuery = queryBuilder({ error: null });
  const paymentUpdate = vi.fn(() => updateQuery);
  const auditInsert = vi.fn(() => auditQuery);

  const svc = {
    rpc: vi.fn(async (_name: string): Promise<{ data: unknown; error: null }> => ({ data: null, error: null })),
    from: vi.fn((table: string) => {
      if (table === "payment_attempts") {
        let selected = "";
        return {
          select: (columns: string) => {
            selected = columns;
            return selected.includes("paystack_authorization_url") ? existingAttemptQuery : settledAttemptQuery;
          },
          update: paymentUpdate,
        };
      }
      if (table === "bookings") return { select: vi.fn(() => bookingQuery) };
      if (table === "audit_logs") return { insert: auditInsert };
      throw new Error(`unexpected table: ${table}`);
    }),
  };
  mocks.serviceClient.mockReturnValue(svc);
  mocks.getPaymentCallbackUrl.mockReturnValue("http://localhost/callback");
  return { svc, paymentUpdate, auditInsert };
}

async function post() {
  return POST(new Request(`http://localhost/api/v1/student/bookings/${bookingId}/payment`, { method: "POST" }), {
    params: Promise.resolve({ id: bookingId }),
  });
}

describe("student payment initialization ambiguity recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("marks the attempt retryable only after Paystack verifies the reference does not exist", async () => {
    const { svc } = setup();
    mocks.initializeTransaction.mockResolvedValue({
      success: false, outcomeUnknown: true, error: "socket timeout",
    });
    mocks.verifyTransaction.mockResolvedValue({
      success: false, notFound: true, error: "Transaction reference not found",
    });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(503);
    expect(body).toMatchObject({ error: expect.anything() });
    expect(mocks.verifyTransaction).toHaveBeenCalledWith(reference);
    expect(svc.rpc).toHaveBeenCalledWith("record_payment_failure", expect.objectContaining({
      p_attempt_id: attemptId,
      p_provider_data: { reference, recovery: "verified_not_found" },
    }));
    expect(svc.rpc).not.toHaveBeenCalledWith("process_verified_payment", expect.anything());
  });

  it("holds an existing pending provider transaction for reconciliation instead of creating another attempt", async () => {
    const { svc, paymentUpdate, auditInsert } = setup();
    mocks.initializeTransaction.mockResolvedValue({
      success: false, outcomeUnknown: true, error: "response lost after provider acceptance",
    });
    mocks.verifyTransaction.mockResolvedValue({
      success: true,
      data: { reference, status: "pending", requested_amount: 250000, amount: 250000, currency: "NGN" },
    });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(503);
    expect(body).toMatchObject({ error: expect.anything() });
    expect(mocks.verifyTransaction).toHaveBeenCalledWith(reference);
    expect(paymentUpdate).toHaveBeenCalledWith(expect.objectContaining({
      status: "processing",
      reconciliation_status: "provider_verification_failed",
    }));
    expect(auditInsert).toHaveBeenCalled();
    expect(svc.rpc).not.toHaveBeenCalledWith("record_payment_failure", expect.anything());
    expect(svc.rpc).not.toHaveBeenCalledWith("process_verified_payment", expect.anything());
  });

  it("settles a verified success on the same attempt without issuing a second reference", async () => {
    const { svc } = setup();
    mocks.initializeTransaction.mockResolvedValue({
      success: false, outcomeUnknown: true, error: "response lost after provider acceptance",
    });
    mocks.verifyTransaction.mockResolvedValue({
      success: true,
      data: {
        reference, status: "success", requested_amount: 250000, amount: 253000,
        currency: "NGN", gateway_response: "Approved", paid_at: "2026-12-12T00:00:00.000Z",
        channel: "card", fees: 3000,
      },
    });
    svc.rpc.mockImplementation(async (name: string) => name === "process_verified_payment"
      ? { data: "booking-1", error: null }
      : { data: null, error: null });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: { payment_status: "success", reference, payment_attempt_id: attemptId } });
    expect(svc.rpc).toHaveBeenCalledWith("process_verified_payment", expect.objectContaining({
      p_attempt_id: attemptId,
      p_provider_data: expect.objectContaining({
        reference, amount: 250000, requested_amount: 250000, total_charged: 253000, currency: "NGN",
      }),
    }));
    expect(mocks.initializeTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.verifyTransaction).toHaveBeenCalledWith(reference);
  });
});
