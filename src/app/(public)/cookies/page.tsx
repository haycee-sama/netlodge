import * as React from "react";
import { Cookie } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LegalPageHeader } from "@/components/public/legal-page-header";

export const metadata = {
  title: "Cookie policy",
  alternates: { canonical: "/cookies" },
};

const cookies = [
  { name: "Supabase Auth session cookies", purpose: "Maintain your signed-in session and refresh authentication securely", duration: "Set by Supabase Auth and session configuration", type: "Essential" },
  { name: "_ga and related Google Analytics cookies", purpose: "Measure visits and page usage on public pages when Google Analytics is configured", duration: "Up to 2 years (provider default)", type: "Analytics" },
];

export default function CookiesPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <LegalPageHeader
        eyebrowKey="legal.eyebrow"
        titleKey="legal.cookies.title"
        descriptionKey="legal.cookies.description"
      />
      <div className="mt-8 space-y-8">
          <section className="space-y-2">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
              <Cookie className="h-5 w-5 text-primary" aria-hidden />
              What are cookies?
            </h2>
            <p className="text-sm text-foreground/90 text-pretty leading-relaxed">
              Cookies are small text files stored on your device. NetLodge uses essential
              authentication cookies to keep your session active and, when configured, Google
              Analytics cookies on public pages. Your theme preference is stored in browser local
              storage, not in a cookie. We do not use cookies to store passwords or full payment
              card numbers. Authentication cookies may contain session tokens, so keep them private.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-semibold tracking-tight">Types of cookies we use</h2>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-muted/30">
                  <tr className="border-b border-border text-left">
                    <th className="px-4 py-3 font-medium">Cookie</th>
                    <th className="px-4 py-3 font-medium">Purpose</th>
                    <th className="px-4 py-3 font-medium">Duration</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                  </tr>
                </thead>
                <tbody>
                  {cookies.map((c) => (
                    <tr key={c.name} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-mono text-xs">{c.name}</td>
                      <td className="px-4 py-3 text-muted-foreground">{c.purpose}</td>
                      <td className="px-4 py-3 text-muted-foreground">{c.duration}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-xs">{c.type}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-semibold tracking-tight">Managing cookies</h2>
            <p className="text-sm text-foreground/90 text-pretty leading-relaxed">
              Essential authentication cookies are needed to sign in and use protected areas.
              You can block analytics cookies through your browser settings; doing so will not
              prevent you from using NetLodge. Blocking essential cookies may prevent sign-in.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-lg font-semibold tracking-tight">Changes</h2>
            <p className="text-sm text-foreground/90 text-pretty leading-relaxed">
              We may update this Policy as the Platform changes or to meet legal requirements.
              We will publish the revised version and, where required, notify users of material changes.
            </p>
          </section>
      </div>
    </div>
  );
}
