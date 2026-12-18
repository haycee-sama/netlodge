import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/admin/finance/refunds/[id]/process/route";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  enforceRateLimit: vi.fn(),
  serviceClient: vi.fn(),
  refundTransaction: vi.fn(),
}));

vi.mock("@/lib/auth/authorization", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/api/rate-limit", () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock("@/lib/api/service-client", () => ({ serviceClient: mocks.serviceClient }));
vi.mock("@/lib/paystack/server", () => ({ refundTransaction: mocks.refundTransaction }));
vi.mock("@/lib/api/request-context", () => ({
  getRequestContext: () => ({ user_agent: "test-agent", correlation_id: "00000000-0000-4000-8000-000000000001" }),
}));

const refundId = "00000000-0000-4000-8000-000000000002";
const providerRefundReference = "NLREF-0123456789abcdef0123456789abcdef";

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/v1/admin/finance/refunds/" + refundId + "/process", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("admin refund process route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue({ profileId: "00000000-0000-4000-8000-000000000003" });
    mocks.enforceRateLimit.mockResolvedValue(null);
  });

  it("requires explicit confirmation before claiming or submitting a refund", async () => {
    const response = await POST(makeRequest({}), { params: Promise.resolve({ id: refundId }) });
    expect(response.status).toBe(400);
    expect(mocks.serviceClient).not.toHaveBeenCalled();
    expect(mocks.refundTransaction).not.toHaveBeenCalled();
  });

  it("submits the approved amount using the deterministic Paystack refund reference", async () => {
    const svc = {
      rpc: vi.fn(async (name: string) => {
        if (name === "claim_paystack_refund_initiation") {
          return {
            data: [{
              refund_id: refundId,
              payment_reference: "NL-PAY-2026-00000001",
              amount_kobo: 50000,
              currency: "NGN",
              provider_refund_reference: providerRefundReference,
            }],
            error: null,
          };
        }
        return { data: refundId, error: null };
      }),
    };
    mocks.serviceClient.mockReturnValue(svc);
    mocks.refundTransaction.mockResolvedValue({
      success: true,
      refundId: "12345",
      refundStatus: "pending",
      refundReference: providerRefundReference,
    });

    const response = await POST(makeRequest({ confirm: true }), { params: Promise.resolve({ id: refundId }) });
    expect(response.status).toBe(200);
    expect(mocks.refundTransaction).toHaveBeenCalledWith(
      "NL-PAY-2026-00000001",
      50000,
      providerRefundReference,
    );
    expect(svc.rpc).toHaveBeenCalledWith("record_paystack_refund_submission", expect.objectContaining({
      p_refund_id: refundId,
      p_provider_refund_id: "12345",
      p_provider_refund_reference: providerRefundReference,
      p_provider_status: "pending",
    }));
  });

  it("blocks automatic retries when the provider submission outcome is unknown", async () => {
    const svc = {
      rpc: vi.fn(async (name: string) => {
        if (name === "claim_paystack_refund_initiation") {
          return {
            data: [{
              refund_id: refundId,
              payment_reference: "NL-PAY-2026-00000001",
              amount_kobo: 50000,
              currency: "NGN",
              provider_refund_reference: providerRefundReference,
            }],
            error: null,
          };
        }
        return { data: refundId, error: null };
      }),
    };
    mocks.serviceClient.mockReturnValue(svc);
    mocks.refundTransaction.mockResolvedValue({
      success: false,
      outcomeUnknown: true,
      error: "network timeout",
    });

    const response = await POST(makeRequest({ confirm: true }), { params: Promise.resolve({ id: refundId }) });
    expect(response.status).toBe(503);
    expect(svc.rpc).toHaveBeenCalledWith("mark_paystack_refund_submission_unknown", expect.objectContaining({
      p_refund_id: refundId,
    }));
    expect(svc.rpc).not.toHaveBeenCalledWith("record_paystack_refund_submission", expect.anything());
  });
});
