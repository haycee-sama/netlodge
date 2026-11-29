/** GET /api/public/faqs — public frequently asked questions. */
import { withErrorHandling, ok } from "@/lib/api/response";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { getClientIp } from "@/lib/api/client-ip";

export const dynamic = "force-dynamic";

const FAQS = [
  { id: 1, category: "general", question: "What is NetLodge?", answer: "NetLodge is a verified student accommodation platform that helps students find and book rooms around Nigerian universities." },
  { id: 2, category: "general", question: "How does booking work?", answer: "Browse properties, select a unit, view the complete cost breakdown, and complete payment. Your booking is confirmed once payment is verified." },
  { id: 3, category: "payments", question: "What payment methods are supported?", answer: "We support Paystack payment processing which accepts cards, bank transfers, and USSD." },
  { id: 4, category: "payments", question: "What is the service fee?", answer: "A 5.5% service fee is charged on top of the rent. This goes to NetLodge for platform maintenance and support." },
  { id: 5, category: "payments", question: "What is the finding fee?", answer: "A 10% finding fee is charged for the first qualifying booking at a property. This may go to an eligible referrer or to NetLodge." },
  { id: 6, category: "payments", question: "Can I get a refund?", answer: "Refund eligibility depends on the booking status and cancellation timing. Contact support to request a refund." },
  { id: 7, category: "verification", question: "Why do I need to verify my account?", answer: "Verification ensures a safe marketplace for all users. Students, landlords, and agents must complete KYC before accessing certain features." },
  { id: 8, category: "booking", question: "Can I cancel a booking?", answer: "Yes, bookings can be cancelled depending on the status. Pending bookings can be cancelled freely. Confirmed bookings may be subject to cancellation policies." },
  { id: 9, category: "property", question: "How are properties verified?", answer: "Properties undergo a verification process where ownership documents and property evidence are reviewed by our verification team." },
  { id: 10, category: "support", question: "How do I contact support?", answer: "You can create a support ticket from your dashboard, or email us at support@netlodge.ng." },
];

export function GET(request: Request) {
  return withErrorHandling(async () => {
    // API-1C Batch 1: IP-keyed read rate-limit (anonymous abuse protection).
    // API-1C Batch 3: reviewed separately from /public/pricing. FAQ stays on
    // the standard read tier (60/min, fail-open). Rationale: the FAQ payload is
    // a static 10-row in-memory array (near-zero compute/DB cost), so a higher
    // ceiling would buy nothing for legitimate users while widening the
    // scraping surface. Pricing was raised to 120/min because it backs
    // multi-property browsing; FAQ has no such access pattern. See the Batch 3
    // implementation report for the per-route rationale table.
    const rl = await enforceRateLimit(`ip:${getClientIp(request)}:public:faqs`, "read");
    if (rl) return rl;

    const url = new URL(request.url);
    const category = url.searchParams.get("category");
    const faqs = category ? FAQS.filter(f => f.category === category) : FAQS;
    return ok(faqs);
  });
}
