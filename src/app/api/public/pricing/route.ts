/** GET /api/public/pricing — public fee information. */
import { withErrorHandling, ok } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";
import { serviceClient } from "@/lib/api/service-client";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous abuse protection).
    // API-1C Batch 3: switched to the public_read tier (120/min, fail-open).
    // Rationale: pricing is a single cheap config read (two cached RPC calls
    // with hardcoded fallback defaults) that prospective students may poll
    // while browsing multiple properties. The Batch 1 uniform 60/min ceiling
    // was an over-restrictive simplification flagged as a Batch 3 tuning
    // candidate. 120/min matches the assessment (§3.2). FAQ and other public
    // routes remain at the standard 60/min read tier (reviewed separately — no
    // business reason to raise limits indiscriminately).
    const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:pricing`, "public_read");
    if (rl) return rl;

    const svc = serviceClient();
    // Read fee rates from the config registry (or fall back to defaults)
    let serviceFeeRate = 0.055;
    let findingFeeRate = 0.10;
    try {
      const { data: serviceVal } = await svc.rpc("get_active_config_value", { p_config_key: "finance.service_fee_rate" });
      if (serviceVal) serviceFeeRate = Number(serviceVal);
      const { data: findingVal } = await svc.rpc("get_active_config_value", { p_config_key: "finance.finding_fee_rate" });
      if (findingVal) findingFeeRate = Number(findingVal);
    } catch { /* fall back to defaults */ }

    return ok({
      service_fee: {
        rate_pct: Math.round(serviceFeeRate * 1000) / 10,
        description: "Charged on top of rent, paid by student to NetLodge.",
        example: "For 250,000 NGN rent, the service fee is " + Math.round(250000 * serviceFeeRate).toLocaleString() + " NGN.",
      },
      finding_fee: {
        rate_pct: Math.round(findingFeeRate * 1000) / 10,
        description: "Charged for the first qualifying booking at a property. Goes to eligible referrer or NetLodge. Waived for same-property renewals.",
        example: "For 250,000 NGN rent, the finding fee is " + Math.round(250000 * findingFeeRate).toLocaleString() + " NGN.",
      },
      caution_fee: {
        description: "Set by the landlord. Refundable security deposit held as liability.",
      },
      legal_fee: {
        description: "Set by the landlord. Covers legal/documentation costs.",
      },
      payment_processing: {
        description: "Processed by Paystack. Rates vary by payment method.",
      },
      note: "All fees are calculated server-side. The displayed total is what you pay.",
    });
  });
}
