"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Building2, Calendar, MessageSquare, Star, Bell, LifeBuoy, Users, ArrowUpRight, ShieldCheck, RefreshCw, Banknote } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";

interface Overview {
  properties: { total: number; published: number; draft: number; pending_verification: number; unpublished: number };
  units: number;
  verification: { verification_status: string | null; verified_at: string | null; payouts_enabled: boolean | null } | null;
  stats: {
    bookings: { total: number; active: number; completed: number; pending: number };
    conversations_count: number;
    reviews_count: number;
    pending_payouts: number;
    unread_notifications: number;
    support_tickets_count: number;
    active_agents: number;
    available_balance_kobo: number;
  };
  recent_bookings: { id: string; reference: string; status: string; check_in_date: string }[];
}

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }
function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" ? "destructive" : s === "completed" || s === "checked_out" ? "outline" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function LandlordDashboardPage() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const res = await fetch("/api/v1/landlord/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message ?? "Landlord overview is unavailable (HTTP " + res.status + ").");
        }
        if (active) setData(json.data);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error && cause.name === "AbortError"
          ? "Your dashboard took too long to load."
          : cause instanceof Error
            ? cause.message
            : "Could not connect to NetLodge. Check your connection and try again.");
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [reloadKey]);

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading your property portfolio" /> title="Your property portfolio, under control" description="Manage your properties, bookings and agents." note="Agents can manage assigned tasks. You keep ownership and financial control." action={<Link href="/landlord/properties" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold">Manage properties <ArrowUpRight className="h-4 w-4" /></Link>} /><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1,2,3,4].map(i => <Card key={i} className="animate-pulse"><CardContent className="h-28 p-5"><div className="h-3 w-24 rounded bg-muted" /><div className="mt-5 h-7 w-16 rounded bg-muted" /></CardContent></Card>)}</div></div>;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero eyebrow="Landlord workspace" title="Your property portfolio, under control" description="Manage your listings, occupancy, bookings and the people you trust to help run your properties." note="Delegate operational work to Agents without giving away ownership or financial control." action={<Link href="/landlord/properties" className="inline-flex h-10 items-center rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">Manage properties</Link>} />

      {error ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Try again</Button></CardContent></Card>
      ) : data ? (
        <>
          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="text-sm font-semibold">Verification status</p>
                {data.verification ? (
                  <>
                    <Badge variant={data.verification.verification_status === "approved" ? "default" : "secondary"}>
                      {data.verification.verification_status ?? "not started"}
                    </Badge>
                    {data.verification.payouts_enabled ? <Badge variant="default">Payouts enabled</Badge> : <Badge variant="outline">Payouts disabled</Badge>}
                  </>
                ) : <Badge variant="outline">Not started</Badge>}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm font-semibold">Available balance</p>
                <p className="mt-2 font-display text-3xl font-semibold tracking-tight tabular-nums">{koboToNaira(data.stats.available_balance_kobo)}</p>
                {data.stats.pending_payouts > 0 ? <p className="text-xs text-muted-foreground">{data.stats.pending_payouts} pending payout request(s)</p> : null}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Properties" value={data.properties.total} sub={`${data.properties.published} published`} href="/landlord/properties" />
            <StatCard icon={<Building2 className="h-4 w-4" aria-hidden />} label="Units" value={data.units} />
            <StatCard icon={<Calendar className="h-4 w-4" aria-hidden />} label="Bookings" value={data.stats.bookings.total} sub={`${data.stats.bookings.active} active`} />
            <StatCard icon={<Users className="h-4 w-4" aria-hidden />} label="Agents" value={data.stats.active_agents} />
            <StatCard icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Messages" value={data.stats.conversations_count} href="/landlord/messages" />
            <StatCard icon={<Star className="h-4 w-4" aria-hidden />} label="Reviews" value={data.stats.reviews_count} href="/landlord/reviews" />
            <StatCard icon={<Bell className="h-4 w-4" aria-hidden />} label="Notifications" value={data.stats.unread_notifications} href="/landlord/notifications" />
            <StatCard icon={<LifeBuoy className="h-4 w-4" aria-hidden />} label="Support" value={data.stats.support_tickets_count} href="/landlord/support" />\n            <StatCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Payouts" value={data.stats.pending_payouts} href="/landlord/payouts" />
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Listing health</p><h2 className="mt-1 font-display text-xl font-semibold tracking-tight">Property status</h2></div><Button asChild size="sm" variant="ghost"><Link href="/landlord/properties">Manage listings</Link></Button></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Draft listings</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.properties.draft}</p><p className="mt-1 text-xs text-muted-foreground">Need more details before publishing</p></CardContent></Card>
              <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Pending verification</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.properties.pending_verification}</p><p className="mt-1 text-xs text-muted-foreground">Awaiting platform review</p></CardContent></Card>
              <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Unpublished</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.properties.unpublished}</p><p className="mt-1 text-xs text-muted-foreground">Not currently visible to students</p></CardContent></Card>
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Recent bookings</h2>
              <Button asChild variant="ghost" size="sm"><Link href="/landlord/bookings">View all</Link></Button>
            </div>
            {data.recent_bookings.length === 0 ? (
              <Card><CardContent className="p-4 text-center text-sm text-muted-foreground">No bookings yet.</CardContent></Card>
            ) : (
              <div className="space-y-2">
                {data.recent_bookings.slice(0, 5).map(b => (
                  <Card key={b.id}>
                    <CardContent className="flex items-center justify-between p-3">
                      <div><p className="text-sm font-medium">{b.reference}</p><p className="text-xs text-muted-foreground">{b.check_in_date}</p></div>
                      {statusBadge(b.status)}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Portfolio tools</p><h2 className="mt-1 font-display text-xl font-semibold tracking-tight">Run your properties</h2></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <QuickLink href="/landlord/properties" icon={<Building2 className="h-4 w-4" aria-hidden />} label="Properties" />
            <QuickLink href="/landlord/bookings" icon={<Calendar className="h-4 w-4" aria-hidden />} label="Bookings" />
            <QuickLink href="/landlord/messages" icon={<MessageSquare className="h-4 w-4" aria-hidden />} label="Messages" />
            <QuickLink href="/landlord/support" icon={<LifeBuoy className="h-4 w-4" aria-hidden />} label="Support" />
            <QuickLink href="/landlord/staff" icon={<Users className="h-4 w-4" aria-hidden />} label="Agent access" />
            <QuickLink href="/landlord/maintenance" icon={<Building2 className="h-4 w-4" aria-hidden />} label="Maintenance" />
            <QuickLink href="/landlord/inspections" icon={<ShieldCheck className="h-4 w-4" aria-hidden />} label="Inspections" />
            <QuickLink href="/landlord/complaints" icon={<LifeBuoy className="h-4 w-4" aria-hidden />} label="Complaints" />
            <QuickLink href="/landlord/team-tasks" icon={<Users className="h-4 w-4" aria-hidden />} label="Team tasks" />
          </div></section>
        </>
      ) : null}
    </div>
  );
}

function StatCard({ icon, label, value, sub, href }: { icon: React.ReactNode; label: string; value: number; sub?: string; href?: string }) {
  const content = (
    <Card className="h-full rounded-2xl border-border/70 bg-card/95 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg"><CardContent className="p-4 space-y-2">
      <div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
      <p className="text-xl font-bold">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </CardContent></Card>
  );
  return href ? <Link href={href} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{content}</Link> : content;
}

function QuickLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Link href={href}><Card className="h-full border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"><CardContent className="flex items-center gap-3 p-4 text-sm font-semibold">{icon} {label}</CardContent></Card></Link>;
}
