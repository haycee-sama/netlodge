import * as React from "react";
import { LegalPageHeader } from "@/components/public/legal-page-header";
import { Card, CardContent } from "@/components/ui/card";

export const metadata = {
  title: "Privacy policy",
  alternates: { canonical: "/privacy" },
};

// Privacy contact — uses the configured support email if available, otherwise
// directs users to the contact page. We do not hardcode an unverified email
// in a legal document.
const PRIVACY_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? null;
const privacyContact = PRIVACY_EMAIL
  ? `email ${PRIVACY_EMAIL}`
  : "use our contact page at /contact";

const sections = [
  {
    title: "1. Who we are",
    body: "NetLodge (\"we\", \"us\") operates the NetLodge accommodation marketplace. This Privacy Policy explains how we collect, use, share and protect your personal data.",
  },
  {
    title: "2. Data we collect",
    body: "We collect: (a) account data — name, email, phone number and role; (b) verification data — identity documents and supporting records submitted by students, landlords and agents, including property ownership and address evidence where required; (c) booking and payment data — booking references and Paystack transaction references; (d) usage data — pages visited, searches and device information; and (e) communications — messages, complaints and support tickets. Card details are handled by the payment provider; NetLodge does not store full card numbers.",
  },
  {
    title: "3. How we use your data",
    body: "We use your data to: verify identity and ownership; facilitate bookings and payments; process payouts and refunds; communicate with you about your account; investigate disputes and safety reports; improve the Platform; comply with legal obligations. We never sell your personal data.",
  },
  {
    title: "4. Legal basis",
    body: "We process your personal data on the basis of: contract (to deliver the booking and listing services you've requested); legal obligation (to comply with Nigerian financial regulations and tax law); legitimate interest (to prevent fraud, abuse and safety incidents); consent (for non-essential marketing communications, which you can withdraw at any time).",
  },
  {
    title: "5. Sharing with third parties",
    body: "We share relevant information with service providers that support hosting, authentication, storage, communications and payment processing, including Supabase, Cloudinary, Vercel and Paystack. We may also disclose information where required by law or to protect users and the Platform. Information shared with another user depends on the enquiry, booking or support interaction and is limited to what is needed for that purpose.",
  },
  {
    title: "6. International transfers",
    body: "Some service providers may process or store information outside Nigeria. Where personal data is transferred internationally, we take the steps required by applicable data protection law. Contact us using the details in this Policy if you need information about a particular transfer.",
  },
  {
    title: "7. Data retention",
    body: "We retain personal data for as long as it is needed for the purpose it was collected, to operate accounts and bookings, resolve disputes, maintain financial and audit records, meet legal obligations and enforce our agreements. Retention periods vary by record type and applicable requirements; we do not promise one fixed period for every category. When data is no longer required, we take steps to delete or de-identify it where appropriate.",
  },
  {
    title: "8. Your rights",
    body: `Under the Nigeria Data Protection Act 2023, you have the right to: access your data; correct inaccurate data; delete your account (subject to ongoing legal obligations); object to processing; data portability; withdraw consent. To exercise these rights, ${privacyContact}.`,
  },
  {
    title: "9. Security",
    body: "We use encryption in transit, database access controls and row-level security to help protect personal data. Verification evidence is stored in private storage, and access is checked before a document can be downloaded. Access is limited according to the user's role and the record they are authorised to view. No online service can guarantee absolute security.",
  },
  {
    title: "10. Children",
    body: "NetLodge is not intended for children under 18. Students under 18 must use the Platform through a parent or legal guardian. We do not knowingly collect data from children under 18 without parental consent.",
  },
  {
    title: "11. Changes to this Policy",
    body: "We may update this Policy from time to time. Material changes will be notified by email at least 30 days before taking effect.",
  },
  {
    title: "12. Contact",
    body: `For privacy questions or requests, ${privacyContact}. You may also ask to be connected with our Data Protection Officer through that channel.`,
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <LegalPageHeader
        eyebrowKey="legal.eyebrow"
        titleKey="legal.privacy.title"
        descriptionKey="legal.privacy.description"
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
        This document is illustrative and is not legal advice. Consult a qualified Nigerian lawyer before relying on this Policy.
      </p>
    </div>
  );
}
