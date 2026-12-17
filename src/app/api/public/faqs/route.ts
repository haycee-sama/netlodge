/** GET /api/public/faqs — public frequently asked questions. */
import { withErrorHandling, ok, fail } from "@/lib/api/response";
import { enforceRateLimit, getClientIp } from "@/lib/api/rate-limit";
import { z } from "zod";

export const dynamic = "force-dynamic";

export const querySchema = z.object({
  category: z.enum(["general", "payments", "verification", "booking", "property", "support"]).optional(),
}).strict();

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
    const rateLimit = await enforceRateLimit(`public:${getClientIp(request)}:faqs:list`, "read", { failClosed: true });
    if (rateLimit) return rateLimit;
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return fail("validation_failed", "Invalid FAQ category");
    const category = parsed.data.category;
    const faqs = category ? FAQS.filter(f => f.category === category) : FAQS;
    return ok(faqs);
  });
}
