"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, Briefcase, Building2, DoorOpen, Calendar, MessageSquare, Star, Bell, LifeBuoy, ArrowUpRight, ClipboardCheck, Wrench, ClipboardList, ShieldCheck, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";

interface Overview {
  agent_profile: { verification_status: string | null; verified_at: string | null; professional_title: string | null; agency_name: string | null } | null;
  assignments: { total: number; active: number; pending: number; expired: number; revoked: number };
  assigned_properties: number;
  assigned_units: number;
  stats: { bookings: number; conversations_count: number; reviews_count: number; unread_notifications: number; support_tickets_count: number };
}

export default function AgentDashboardPage() {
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
        const res = await fetch("/api/v1/agent/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok || !json?.data) {
          throw new Error(json?.error?.message ?? "Agent overview is unavailable (HTTP " + res.status + ").");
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

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading your assigned operations" /> title="Keep every assigned property moving" description="A focused view of the properties, bookings and operational work delegated to you by their owners." note="Your access stays limited to the properties and capabilities assigned to your account." action={<Link href="/agent/assignments" className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold">View assignments <ArrowUpRight className="h-4 w-4" /></Link>} /><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1,2,3,4].map(i => <Card key={i} className="animate-pulse"><CardContent className="h-28 p-5"><div className="h-3 w-24 rounded bg-muted" /><div className="mt-5 h-7 w-16 rounded bg-muted" /></CardContent></Card>)}</div></div>;

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <WorkspaceHero eyebrow="Agent workspace" title="Keep every assigned property moving" description="A focused view of the properties, bookings and operational work delegated to you by their owners." note="Your access stays limited to the properties and capabilities assigned to your account." action={<Link href="/agent/assignments" className="inline-flex h-10 items-center rounded-lg border px-4 text-sm font-semibold shadow-sm transition hover:-translate-y-0.5">View assignments</Link>} />
      {error ? <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Try again</Button></CardContent></Card> : data ? (
        <>
          <Card className="overflow-hidden border-border/70 shadow-sm">
            <div className="h-1.5 bg-gradient-to-r from-emerald-800 via-emerald-600 to-amber-400" />
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Professional profile</p>
              {data.agent_profile ? (
                <>
                  <p className="text-lg font-medium">{data.agent_profile.professional_title ?? "Agent"}</p>
                  {data.agent_profile.agency_name ? <p className="text-sm text-muted-foreground">{data.agent_profile.agency_name}</p> : null}
                  <Badge variant={data.agent_profile.verification_status === "approved" ? "default" : "secondary"}>
                    KYC: {data.agent_profile.verification_status ?? "not started"}
                  </Badge>
                </>
              ) : <Badge variant="outline">No agent profile yet</Badge>}</div>
              <div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3" /> Delegated access</Badge><Link href="/agent/profile" className="text-xs font-semibold text-primary hover:underline">View profile</Link></div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={<Building2 className="h-4 w-4" />} label="Properties" value={data.assigned_properties} href="/agent/assignments" />
            <Stat icon={<DoorOpen className="h-4 w-4" />} label="Units" value={data.assigned_units} />
            <Stat icon={<Briefcase className="h-4 w-4" />} label="Active assignments" value={data.assignments.active} href="/agent/assignments" />
            <Stat icon={<Calendar className="h-4 w-4" />} label="Bookings" value={data.stats.bookings} href="/agent/bookings" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Pending assignments</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.assignments.pending}</p><p className="mt-1 text-xs text-muted-foreground">Awaiting your response</p></CardContent></Card>
            <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Expired assignments</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.assignments.expired}</p><p className="mt-1 text-xs text-muted-foreground">No longer grant access</p></CardContent></Card>
            <Card className="border-border/70 bg-muted/20 shadow-none"><CardContent className="p-4"><p className="text-xs text-muted-foreground">Revoked assignments</p><p className="mt-2 font-display text-2xl font-semibold tabular-nums">{data.assignments.revoked}</p><p className="mt-1 text-xs text-muted-foreground">Access withdrawn by owner</p></CardContent></Card>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={<MessageSquare className="h-4 w-4" />} label="Messages" value={data.stats.conversations_count} href="/agent/messages" />
            <Stat icon={<Star className="h-4 w-4" />} label="Reviews" value={data.stats.reviews_count} />
            <Stat icon={<Bell className="h-4 w-4" />} label="Notifications" value={data.stats.unread_notifications} href="/agent/notifications" />
            <Stat icon={<LifeBuoy className="h-4 w-4" />} label="Support" value={data.stats.support_tickets_count} href="/agent/support" />
          </div>

          <section className="space-y-3"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Operations desk</p><h2 className="mt-1 font-display text-xl font-semibold tracking-tight">Your day-to-day tools</h2><p className="mt-1 text-sm text-muted-foreground">Only the tools available under your current property assignments.</p></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <QuickLink href="/agent/assignments" icon={<Briefcase className="h-4 w-4" />} label="Assignments" />
            <QuickLink href="/agent/bookings" icon={<Calendar className="h-4 w-4" />} label="Bookings" />
            <QuickLink href="/agent/messages" icon={<MessageSquare className="h-4 w-4" />} label="Messages" />
            <QuickLink href="/agent/support" icon={<LifeBuoy className="h-4 w-4" />} label="Support" />
            <QuickLink href="/agent/maintenance" icon={<Wrench className="h-4 w-4" />} label="Maintenance" />
            <QuickLink href="/agent/inspections" icon={<ClipboardCheck className="h-4 w-4" />} label="Inspections" />
            <QuickLink href="/agent/team-tasks" icon={<ClipboardList className="h-4 w-4" />} label="Team tasks" />
            <QuickLink href="/agent/complaints" icon={<MessageSquare className="h-4 w-4" />} label="Tenant complaints" />
          </div></section>
        </>
      ) : null}
    </div>
  );
}
function Stat({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: number; href?: string }) {
  const c = <Card className="h-full rounded-2xl border-border/70 bg-card/95 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg"><CardContent className="p-4 space-y-2"><div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div><p className="text-xl font-bold">{value}</p></CardContent></Card>;
  return href ? <Link href={href} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c}</Link> : c;
}
function QuickLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Link href={href}><Card className="h-full border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md"><CardContent className="flex items-center gap-3 p-4 text-sm font-semibold">{icon} {label}</CardContent></Card></Link>;
}
