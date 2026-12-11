import * as React from "react";
import { LegalPageHeader } from "@/components/public/legal-page-header";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = {
  title: "Terms of service",
  alternates: { canonical: "/terms" },
};

const sections = [
  {
    title: "1. Acceptance of terms",
    body: "By accessing or using NetLodge (the \"Platform\"), you agree to be bound by these Terms of Service (\"Terms\"). If you do not agree, you may not access or use the Platform. These Terms form a legally binding agreement between you and NetLodge Technologies Ltd. (\"NetLodge\", \"we\", \"us\").",
  },
  {
    title: "2. Nature of the Platform",
    body: "NetLodge is a marketplace that connects students seeking accommodation with landlords and their authorised representatives. NetLodge is not a party to any lease agreement between a student and a landlord. We facilitate discovery, booking, payment processing and dispute resolution, but the landlord-tenant relationship is governed by the lease agreement executed between the parties.",
  },
  {
    title: "3. Eligibility",
    body: "You must be at least 18 years old and legally capable of entering into binding contracts to use NetLodge. Students under 18 must use the Platform through a parent or legal guardian. Landlords must have legal authority to lease the properties they list, either as owners or through an authorised representative with documented authority.",
  },
  {
    title: "4. Verification",
    body: "Landlords must submit a government-issued ID and property-ownership evidence before a property can be published. NetLodge may refuse, request more information or revoke verification. Verification confirms that the submitted identity and ownership documents have been reviewed; it is not an endorsement, a guarantee of legal title or property condition, or an on-site inspection.",
  },
  {
    title: "5. Bookings and payment",
    body: "Bookings are made through the Platform via Paystack-processed payments. The Platform uses a server-controlled hold system: a temporary hold reserves a specific rentable unit for a defined period pending payment. Bookings are confirmed only after the backend confirms payment from Paystack. Off-platform payments are not protected by NetLodge and may result in forfeiture of booking protections.",
  },
  {
    title: "6. Refunds and cancellations",
    body: "A booking can be cancelled only while its status and the applicable booking rules allow cancellation. Cancelling a booking does not itself guarantee a refund; paid bookings are not automatically refunded through the cancellation action. Submit a refund request for an eligible successful payment. Each request is reviewed before any refund is approved and processed. Refund destination and timing depend on the verified details supplied for that request and the payment provider and receiving bank. Caution deposits are handled under the applicable tenancy agreement, subject to documented deductions.",
  },
  {
    title: "7. Landlord obligations",
    body: "Landlords must accurately describe their properties and rentable units, including photographs that depict the actual unit (or clearly label representative imagery). Landlords must maintain properties in habitable condition, honour confirmed bookings, and respond to student communications within a reasonable time. NetLodge may suspend or remove listings that violate these obligations.",
  },
  {
    title: "8. Prohibited conduct",
    body: "You may not use NetLodge to list illegal properties, misrepresent units, solicit off-platform payments, harass other users, discriminate on the basis of tribe, religion, gender or other protected characteristics, or attempt to circumvent verification. Violations may result in account or listing restrictions and other action permitted by applicable law and these Terms.",
  },
  {
    title: "9. Fees",
    body: "Applicable booking charges — such as rent, service, finding, legal or caution fees — are shown in the price breakdown before payment. Any payout or transfer charge, where applicable, must be shown in the relevant payout flow before you proceed.",
  },
  {
    title: "10. Liability",
    body: "NetLodge facilitates transactions but is not liable for the conduct of landlords or students, the condition of properties, or breaches of lease agreements. Our liability is limited to the service fees collected on the relevant transaction. We are not liable for indirect, incidental or consequential damages.",
  },
  {
    title: "11. Changes to these Terms",
    body: "We may update these Terms from time to time. Material changes will be notified by email and via in-platform notification at least 30 days before taking effect. Continued use of the Platform after the effective date constitutes acceptance of the updated Terms.",
  },
  {
    title: "12. Governing law",
    body: "These Terms are governed by the laws of the Federal Republic of Nigeria. Disputes are subject to the exclusive jurisdiction of the courts of Lagos State, Nigeria.",
  },
];

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <LegalPageHeader
        eyebrowKey="legal.eyebrow"
        titleKey="legal.terms.title"
        descriptionKey="legal.terms.description"
      />
      <Card className="mt-8">
        <CardContent className="space-y-6 p-6 sm:p-8">
          {sections.map((s) => (
            <section key={s.title}>
              <h2 className="font-display text-lg font-semibold tracking-tight">{s.title}</h2>
              <p className="mt-2 text-sm text-foreground/90 text-pretty leading-relaxed">{s.body}</p>
            </section>
          ))}
        </CardContent>
      </Card>
      <p className="mt-6 text-xs text-muted-foreground">
        This document is illustrative and is not legal advice. Consult a qualified Nigerian lawyer before relying on these Terms.
      </p>
    </div>
  );
}
