"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Rocket,
  Building2,
  DoorOpen,
  CalendarCheck,
  Banknote,
  ArrowRight,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { Alert, AlertDescription } from "@/components/ui/alert";

// Onboarding steps — verification is now integrated into the property
// wizard (Step 5: upload CAC + ID + utility bill). No separate KYC step.
const onboardingSteps = [
  {
    icon: Building2,
    title: "List your first property",
    description: "Use the multi-step wizard to describe your building, location, facilities, upload photos, and submit verification documents (CAC, ID, utility bill). Verification is included in the property creation flow — no separate KYC step needed.",
    href: "/landlord/properties/new",
    cta: "Add a property",
  },
  {
    icon: ShieldCheck,
    title: "Track verification status",
    description: "After submitting a property, a verification officer reviews your documents within 48 hours. Track the status on the verification page. Each property requires its own verification submission.",
    href: "/landlord/verification",
    cta: "View verification",
  },
  {
    icon: DoorOpen,
    title: "Organise rooms & floors",
    description: "Create floors, then add rooms. Use bulk-create for hundreds of rooms at once. Set pricing and availability per room.",
    href: "/landlord/rooms/new",
    cta: "Add rooms",
  },
  {
    icon: CalendarCheck,
    title: "Manage bookings",
    description: "Approve holds, track payments, and confirm bookings as students reserve rooms. You'll be notified by email + SMS when a booking is confirmed.",
    href: "/landlord/bookings",
    cta: "View bookings",
  },
  {
    icon: Banknote,
    title: "Receive payouts",
    description: "Set your bank account and watch payouts land after each booking is completed. Payouts are processed weekly.",
    href: "/landlord/payouts",
    cta: "Set up payouts",
  },
];

export default function LandlordOnboardingPage() {
  const { session } = useAuth();
  const router = useRouter();
  const [checked, setChecked] = React.useState(false);

  // Bug 5 fix: If the landlord has already completed onboarding (has properties
  // or profile_completed = true), redirect to the dashboard instead of showing
  // the onboarding page.
  React.useEffect(() => {
    if (!session?.userId) { setChecked(true); return; }
    const supabase = createClient();
    // Check if landlord has any properties
    supabase
      .from("properties")
      .select("id", { count: "exact", head: true })
      .eq("landlord_id", session.userId)
      .then(({ count, error }) => {
        if (error) {
          setChecked(true);
          return;
        }
        if ((count ?? 0) > 0) {
          router.replace("/landlord");
        } else {
          setChecked(true);
        }
      }, () => setChecked(true)); // reject handler — don't hang on network error
  }, [session, router]);

  if (!checked) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Get started"
        title={`Welcome to NetLodge${session ? `, ${session.firstName}` : ""}`}
        description="Five steps to your first verified listing and your first booking payout."
      />

      <Alert className="border-primary/20 bg-primary/5">
        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
        <AlertDescription className="text-sm">
          <strong>Why do I need to complete this?</strong> NetLodge verifies every landlord
          before they can list properties or receive bookings. This protects students and ensures
          a trusted marketplace. You won't be able to create listings, receive bookings, or
          receive payouts until your first property is verified — it takes about 10 minutes.
        </AlertDescription>
      </Alert>

      <Card className="border-primary/20 bg-gradient-to-br from-primary/5 via-card to-accent/10">
        <CardContent className="flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="space-y-2">
            <Badge variant="outline" className="gap-1.5 border-primary/30 bg-primary/5 text-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              You're 5 steps away
            </Badge>
            <h2 className="font-display text-2xl font-bold tracking-tight">
              From sign-up to first payout
            </h2>
            <p className="max-w-xl text-muted-foreground text-pretty">
              Each step below unlocks the next. You can pause at any time — your progress is saved.
              Verification documents (CAC, ID, utility bill) are submitted as part of the property wizard — no separate KYC step.
            </p>
          </div>
          <Button asChild size="lg">
            <Link href="/landlord/properties/new">
              <Rocket className="mr-2 h-4 w-4" aria-hidden />
              Start
            </Link>
          </Button>
        </CardContent>
      </Card>

      <ol className="space-y-3">
        {onboardingSteps.map((s, i) => (
          <li key={s.title}>
            <Card>
              <CardContent className="flex items-center gap-4 p-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <s.icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-muted-foreground">STEP {i + 1}</span>
                  </div>
                  <p className="font-medium">{s.title}</p>
                  <p className="text-sm text-muted-foreground text-pretty">{s.description}</p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href={s.href}>
                    {s.cta}
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
