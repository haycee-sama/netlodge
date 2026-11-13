"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, CheckCircle2, Circle, ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-components";

interface Overview {
  verification_status: string;
  payouts_enabled: boolean;
  properties_count?: number;
}

export default function LandlordOnboardingPage() {
  const [overview, setOverview] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/overview", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null;
        if (res.ok && json?.data) {
          const d = json.data as Record<string, unknown>;
          const v = (d.verification ?? {}) as Record<string, unknown>;
          setOverview({
            verification_status: String(v.verification_status ?? "not_submitted"),
            payouts_enabled: Boolean(v.payouts_enabled),
            properties_count: Number((d.properties as Record<string, unknown> | undefined)?.total ?? 0),
          });
        }
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const steps = [
    {
      title: "Complete your profile",
      description: "Add your name, phone number, and business name.",
      href: "/landlord/profile",
      actionLabel: "Edit profile",
      done: true, // profile always exists at this point
    },
    {
      title: "Add your first property",
      description: "Create a property listing with photos, facilities, and units.",
      href: "/landlord/properties",
      actionLabel: "Add property",
      done: (overview?.properties_count ?? 0) > 0,
    },
    {
      title: "Submit for verification",
      description: "Submit your identity and business documents for verification.",
      href: "/landlord/verification",
      actionLabel: "Start verification",
      done: overview?.verification_status === "approved",
    },
    {
      title: "Enable payouts",
      description: "Once verified, payouts are enabled and you can request withdrawals.",
      href: "/landlord/payouts",
      actionLabel: "View payouts",
      done: overview?.payouts_enabled,
    },
  ];

  const completedCount = steps.filter(s => s.done).length;
  const progress = Math.round((completedCount / steps.length) * 100);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Get started" title="Welcome to NetLodge" description="Complete these steps to start receiving bookings." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      )}

      {/* Progress card */}
      <Card>
        <CardContent className="space-y-3 p-6">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Onboarding progress</p>
            <p className="text-sm text-muted-foreground">{completedCount} of {steps.length} complete</p>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          {progress === 100 && (
            <p className="text-sm text-muted-foreground">You're all set! Your account is ready to receive bookings and payouts.</p>
          )}
        </CardContent>
      </Card>

      {/* Steps */}
      <div className="space-y-3">
        {steps.map((step, i) => (
          <Card key={i} className={step.done ? "opacity-75" : ""}>
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                {step.done ? <CheckCircle2 className="h-5 w-5 text-green-600" aria-hidden /> : <Circle className="h-5 w-5 text-muted-foreground" aria-hidden />}
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{step.title}</p>
                  <p className="text-xs text-muted-foreground">{step.description}</p>
                </div>
              </div>
              {!step.done && (
                <Button asChild size="sm" variant="ghost">
                  <Link href={step.href}>{step.actionLabel ?? "Go"} <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
