import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  enforceRateLimit: vi.fn(),
  serviceClient: vi.fn(),
  initiateTransfer: vi.fn(),
  verifyTransfer: vi.fn(),
  getRequestContext: vi.fn(),
}));

vi.mock("@/lib/auth/authorization", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock("@/lib/api/service-client", () => ({ serviceClient: mocks.serviceClient }));
vi.mock("@/lib/paystack/server", () => ({
  initiateTransfer: mocks.initiateTransfer,
  isPaystackTestKey: (value: string) => typeof value === "string" && value.startsWith("sk_test_"),
  verifyTransfer: mocks.verifyTransfer,
}));
vi.mock("@/lib/api/request-context", () => ({ getRequestContext: mocks.getRequestContext }));

import { POST } from "@/app/api/v1/admin/finance/payouts/[id]/execute/route";

const payoutId = "11111111-1111-4111-8111-111111111111";
const attemptId = "22222222-2222-4222-8222-222222222222";
const transferReference = "nlp_0123456789abcdef0123456789abcdef_1";

function thenableQuery() {
  const query: any = {
    eq: vi.fn(() => query),
    update: vi.fn(() => query),
    insert: vi.fn(() => query),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
  };
  return query;
}

function setup(attemptStatus = "initiating", outcome = "executed") {
  vi.stubEnv("PAYOUTS_ENABLED", "true");
  vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_route_regression");
  mocks.requirePermission.mockResolvedValue({ profileId: "checker-profile" });
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.getRequestContext.mockReturnValue({ correlation_id: "corr-payout-test", user_agent: "vitest" });

  const svc = {
    rpc: vi.fn(async (name: string) => {
      if (name === "prepare_payout_transfer") {
        return {
          data: [{
            attempt_id: attemptId,
            transfer_reference: transferReference,
            recipient_code: "RCP_TEST_VERIFIED",
            amount_kobo: 250000,
            currency: "NGN",
            attempt_status: attemptStatus,
          }],
          error: null,
        };
      }
      if (name === "record_payout_transfer_result") return { data: outcome, error: null };
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === "payout_requests" || table === "audit_logs") return thenableQuery();
      throw new Error(`unexpected table: ${table}`);
    }),
  };
  mocks.serviceClient.mockReturnValue(svc);
  return svc;
}

async function post() {
  return POST(new Request(`http://localhost/api/v1/admin/finance/payouts/${payoutId}/execute`, {
    method: "POST",
  }), { params: Promise.resolve({ id: payoutId }) });
}

describe("admin payout execution route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("initializes, verifies and records a new Paystack transfer before reporting execution", async () => {
    const svc = setup("initiating", "executed");
    mocks.initiateTransfer.mockResolvedValue({ data: { transfer_code: "TRF_TEST" }, error: null, outcomeUnknown: false });
    mocks.verifyTransfer.mockResolvedValue({
      success: true,
      data: {
        reference: transferReference, amount: 250000, currency: "NGN",
        status: "success", transfer_code: "TRF_TEST", id: 123,
      },
    });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      data: {
        payout_id: payoutId,
        transfer_attempt_id: attemptId,
        transfer_reference: transferReference,
        transfer_status: "success",
        payout_status: "executed",
      },
    });
    expect(mocks.initiateTransfer).toHaveBeenCalledWith({
      amountKobo: 250000, recipientCode: "RCP_TEST_VERIFIED", reference: transferReference,
    });
    expect(mocks.verifyTransfer).toHaveBeenCalledWith(transferReference);
    expect(svc.rpc).toHaveBeenCalledWith("record_payout_transfer_result", expect.objectContaining({
      p_attempt_id: attemptId,
      p_provider_status: "success",
      p_provider_data: expect.objectContaining({
        reference: transferReference, amount: 250000, currency: "NGN", status: "success",
      }),
      p_actor_user_id: "checker-profile",
    }));
  });

  it("holds an ambiguous initialization when Paystack cannot verify the reference", async () => {
    const svc = setup("initiating", "unknown");
    mocks.initiateTransfer.mockResolvedValue({
      data: null, error: "socket timeout", outcomeUnknown: true,
    });
    mocks.verifyTransfer.mockResolvedValue({
      success: false, notFound: true, error: "Transfer reference not found",
    });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(409);
    expect(body).toMatchObject({ error: { code: "conflict" } });
    expect(mocks.verifyTransfer).toHaveBeenCalledWith(transferReference);
    expect(svc.rpc).toHaveBeenCalledWith("record_payout_transfer_result", expect.objectContaining({
      p_attempt_id: attemptId,
      p_provider_status: "unknown",
    }));
  });

  it("verifies an existing attempt without initializing a second provider transfer", async () => {
    const svc = setup("pending", "executed");
    mocks.verifyTransfer.mockResolvedValue({
      success: true,
      data: {
        reference: transferReference, amount: 250000, currency: "NGN",
        status: "success", transfer_code: "TRF_RECOVERED", id: 456,
      },
    });

    const response = await post();
    const body = await response.json() as any;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ data: { payout_status: "executed", transfer_status: "success" } });
    expect(mocks.initiateTransfer).not.toHaveBeenCalled();
    expect(mocks.verifyTransfer).toHaveBeenCalledWith(transferReference);
    expect(svc.rpc).toHaveBeenCalledWith("record_payout_transfer_result", expect.objectContaining({
      p_attempt_id: attemptId, p_provider_status: "success",
    }));
  });

  it("keeps payout execution disabled unless explicitly enabled", async () => {
    vi.stubEnv("PAYOUTS_ENABLED", "false");
    const response = await post();
    expect(response.status).toBe(403);
    expect(mocks.serviceClient).not.toHaveBeenCalled();
    expect(mocks.initiateTransfer).not.toHaveBeenCalled();
  });
});
