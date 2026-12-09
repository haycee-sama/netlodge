"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity, AlertCircle, ArrowRight, Banknote, BadgeCheck, Building2, DoorOpen,
  CalendarDays, ClipboardList, LifeBuoy, RefreshCw, ShieldAlert, Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { useAuth } from "@/lib/auth/auth-context";

interface Overview {
  total_users: number;
  total_properties: number;
  total_bookings: number;
  pending_verifications: number;
  pending_payouts: number;
  open_tickets: number;
  open_risk_flags: number;
  units_total: number;
  units_available: number;
  published_properties: number;
  published_reviews: number;
  hidden_reviews: number;
  reconciliation_exceptions: number;
}

const metricCards = [
  { key: "total_users", label: "Platform users", hint: "All registered accounts", href: "/admin/users", icon: Users },
  { key: "total_properties", label: "Properties", hint: "Across the marketplace", href: "/admin/operations", icon: Building2 },
  { key: "total_bookings", label: "Bookings", hint: "Booking records", href: "/admin/operations", icon: CalendarDays },
  { key: "pending_verifications", label: "Verification queue", hint: "Awaiting review", href: "/admin/verification/queue", icon: BadgeCheck, attention: true },
  { key: "pending_payouts", label: "Pending payouts", hint: "Finance review required", href: "/admin/finance/payouts", icon: Banknote, attention: true },
  { key: "open_tickets", label: "Open support tickets", hint: "Needs staff attention", href: "/admin/support/tickets", icon: LifeBuoy },
  { key: "open_risk_flags", label: "Open risk flags", hint: "Requires investigation", href: "/admin/risk/flags", icon: ShieldAlert, attention: true },
] as const;

const workQueues = [
  { title: "Verification", description: "Review identity and property verification cases.", href: "/admin/verification/queue", action: "Open review queue", icon: BadgeCheck },
  { title: "Finance", description: "Review payouts, refunds, reconciliation and ledger exceptions.", href: "/admin/finance", action: "Open finance", icon: Banknote },
  { title: "Support", description: "Work through tickets, escalations and customer responses.", href: "/admin/support/tickets", action: "Open support", icon: LifeBuoy },
  { title: "Operations", description: "Monitor marketplace activity, properties and bookings.", href: "/admin/operations", action: "Open operations", icon: ClipboardList },
] as const;

export default function AdminDashboardPage() {
  const { session } = useAuth();
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const read = async (path: string) => {
        const res = await fetch(path, {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
        });
        const json = await res.json().catch(() => null) as { data?: unknown; pagination?: { total?: number }; error?: { message?: string } } | null;
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message ?? ("Could not load " + path + " (HTTP " + res.status + ")."));
        }
        return json;
      };

      // Compose the command centre from the domain APIs. Each endpoint enforces
      // its own permission; missing/failed domain data fails the overview
      // visibly instead of being represented as a fabricated zero.
      const [adminResponse, operationsResponse, financeResponse, riskResponse] = await Promise.all([
        read("/api/v1/admin/overview"),
        read("/api/v1/admin/operations/overview"),
        read("/api/v1/admin/finance/overview"),
        read("/api/v1/admin/risk/flags?status=open&per_page=1"),
      ]);

      const admin = adminResponse.data as { users: { total: number }; verification_cases: { pending: number } };
      const operations = operationsResponse.data as {
        properties: Record<string, number>;
        bookings: Record<string, number>;
        units: { total: number; available: number };
        reviews: { published: number; hidden: number };
        support_tickets_open: number;
      };
      const finance = financeResponse.data as { metrics: { outstanding_payouts_count: number; reconciliation_exceptions_count: number } };
      const sum = (values: Record<string, number>) => Object.values(values).reduce((total, value) => total + Number(value || 0), 0);

      setData({
        total_users: admin.users.total,
        total_properties: sum(operations.properties),
        total_bookings: sum(operations.bookings),
        pending_verifications: admin.verification_cases.pending,
        pending_payouts: finance.metrics.outstanding_payouts_count,
        open_tickets: operations.support_tickets_open,
        open_risk_flags: riskResponse.pagination?.total ?? 0,
        units_total: operations.units.total,
        units_available: operations.units.available,
        published_properties: operations.properties.published ?? 0,
        published_reviews: operations.reviews.published,
        hidden_reviews: operations.reviews.hidden,
        reconciliation_exceptions: finance.metrics.reconciliation_exceptions_count,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The admin overview could not be reached. Check your connection and try again.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void loadOverview(); }, [loadOverview]);

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero
        eyebrow={session?.role === "root_admin" ? "Root administrator command" : "Platform command"}
        title={session?.role === "root_admin" ? "Platform control, with accountability." : "Good to have you back."}
        description="A clear view of the marketplace, the teams supporting it and the work that needs attention."
        note={session?.role === "root_admin" ? "Root-level actions remain protected by server-side authorization, reauthentication and audit logging." : "Administrative access is permission-scoped. Your workspace and available actions follow your signed-in role."}
        action={<Link href="/admin/testing" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">Open test centre <Activity className="h-4 w-4" /></Link>}
      />

      {error ? (
        <Card className="border-destructive/25">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 text-sm">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div><p className="font-semibold">Overview unavailable</p><p className="mt-1 text-muted-foreground">{error}</p></div>
            </div>
            <Button variant="outline" onClick={() => void loadOverview()} disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Marketplace pulse</p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">The numbers that matter</h2>
          </div>
          <Badge variant="outline" className="gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {loading ? "Refreshing" : "Latest available snapshot"}</Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metricCards.map((metric) => {
            const Icon = metric.icon;
            const value = data?.[metric.key];
            const content = (
              <Card className="group h-full border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                <CardContent className="p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">{metric.label}</p>
                      <p className="mt-3 font-display text-3xl font-semibold tracking-tight tabular-nums">
                        {loading ? <span className="inline-block h-8 w-16 animate-pulse rounded-md bg-muted align-middle" /> : typeof value === "number" ? value.toLocaleString("en-NG") : "—"}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">{metric.hint}</p>
                    </div>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${("attention" in metric && metric.attention) ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" : "bg-primary/10 text-primary"}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3 text-xs font-medium text-muted-foreground group-hover:text-primary">
                    <span>View details</span><ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>
            );
            return <Link key={metric.key} href={metric.href} aria-label={`View ${metric.label}`}>{content}</Link>;
          })}
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.35fr_0.85fr]">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Team workspaces</p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Keep the platform moving</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {workQueues.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className="group">
                  <Card className="h-full border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
                    <CardContent className="flex h-full flex-col p-5">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-foreground"><Icon className="h-5 w-5" /></span>
                      <h3 className="mt-4 font-semibold">{item.title}</h3>
                      <p className="mt-1 flex-1 text-sm leading-6 text-muted-foreground">{item.description}</p>
                      <span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-primary">{item.action}<ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" /></span>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        </div>

        <Card className="h-fit border-border/70 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Platform mix</CardTitle>
            <p className="text-sm text-muted-foreground">Account and listing counts from the latest overview response.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {[
              { label: "Total units", value: data?.units_total, icon: Building2 },
              { label: "Available units", value: data?.units_available, icon: DoorOpen },
              { label: "Published reviews", value: data?.published_reviews, icon: BadgeCheck },
              { label: "Reconciliation exceptions", value: data?.reconciliation_exceptions, icon: AlertCircle },
            ].map((item) => {
              const Icon = item.icon;
              return <div key={item.label} className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="h-4 w-4" />{item.label}</span><span className="font-semibold tabular-nums">{loading || typeof item.value !== "number" ? "—" : item.value.toLocaleString("en-NG")}</span></div>;
            })}
            <div className="border-t border-border/60 pt-3">
              <Link href="/admin/testing" className="flex items-center justify-between gap-3 rounded-lg bg-muted/55 px-3 py-3 text-sm font-medium transition hover:bg-muted">
                <span className="flex items-center gap-2"><Activity className="h-4 w-4 text-primary" />Quality assurance centre</span><ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

