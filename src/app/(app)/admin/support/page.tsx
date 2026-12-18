"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpCircle, BarChart3, Clock3, RefreshCw, Ticket, Users, Inbox, BookOpen } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface QueueItem { id?: string }
interface QueueResponse { overdue?: QueueItem[]; escalated?: QueueItem[]; unassigned?: QueueItem[]; counts?: { overdue?: number; escalated?: number; unassigned?: number } }

export default function AdminSupportDashboardPage() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [stats, setStats] = React.useState({ escalated: 0, unassigned: 0, overdue: 0 });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/support/operations/queue", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" });
      const json = await res.json().catch(() => null) as { data?: QueueResponse; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load the support queue (HTTP ${res.status}).`);
      if (!json?.data) throw new Error("The support queue returned an unexpected response.");
      setStats({
        escalated: json.data.counts?.escalated ?? json.data.escalated?.length ?? 0,
        unassigned: json.data.counts?.unassigned ?? json.data.unassigned?.length ?? 0,
        overdue: json.data.counts?.overdue ?? json.data.overdue?.length ?? 0,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The support queue could not be reached.");
    } finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const metrics = [
    { label: "Overdue response", value: stats.overdue, hint: "Tickets beyond response target", icon: <Clock3 className="h-5 w-5" />, href: "/admin/support/tickets" },
    { label: "Escalated", value: stats.escalated, hint: "Needs supervisor attention", icon: <ArrowUpCircle className="h-5 w-5" />, href: "/admin/support/escalations" },
    { label: "Unassigned", value: stats.unassigned, hint: "Waiting for an owner", icon: <Users className="h-5 w-5" />, href: "/admin/support/tickets" },
  ];
  const tools = [
    { label: "Ticket workspace", detail: "Prioritise, assign and respond to customer requests.", href: "/admin/support/tickets", icon: <Inbox className="h-5 w-5" /> },
    { label: "Escalations", detail: "Review urgent cases and supervisor hand-offs.", href: "/admin/support/escalations", icon: <ArrowUpCircle className="h-5 w-5" /> },
    { label: "Support reports", detail: "Understand response times and team workload.", href: "/admin/support/reports", icon: <BarChart3 className="h-5 w-5" /> },
    { label: "Knowledge base", detail: "Maintain reusable answers and help content.", href: "/admin/support/knowledge-base", icon: <BookOpen className="h-5 w-5" /> },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <PageHeader eyebrow="Customer experience · Support" title="Resolve the issue, not just the ticket." description="A live view of the support workload. Keep ownership clear, protect private conversations and move escalations to the right person." actions={<Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh queue</Button>} />
      {error ? <Card className="border-destructive/30"><CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><p className="flex items-start gap-2 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p><Button variant="outline" size="sm" onClick={() => void load()}>Try again</Button></CardContent></Card> : null}
      <section className="grid gap-4 md:grid-cols-3">
        {metrics.map((metric) => <Link key={metric.label} href={metric.href} className="group"><Card className="h-full overflow-hidden border-border/70 transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg"><CardContent className="relative p-5"><div className="flex items-start justify-between"><div><p className="text-sm font-medium text-muted-foreground">{metric.label}</p><p className="mt-3 font-display text-4xl font-bold tracking-tight tabular-nums">{loading ? "—" : metric.value.toLocaleString("en-NG")}</p><p className="mt-1 text-xs text-muted-foreground">{metric.hint}</p></div><span className="rounded-2xl bg-primary/10 p-3 text-primary">{metric.icon}</span></div><div className="mt-5 border-t border-border/70 pt-3 text-xs font-semibold text-primary">Open queue <span aria-hidden>↗</span></div></CardContent></Card></Link>)}
      </section>
      <section className="space-y-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-primary">Support operations</p><h2 className="mt-1 font-display text-2xl font-bold tracking-tight">Your team workspace</h2><p className="mt-1 text-sm text-muted-foreground">Tools for ticket ownership, escalations and consistent customer answers.</p></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{tools.map((tool) => <Link key={tool.href} href={tool.href} className="group"><Card className="h-full transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-md"><CardContent className="flex h-full flex-col p-5"><span className="w-fit rounded-xl bg-muted p-3 text-foreground">{tool.icon}</span><h3 className="mt-4 font-semibold">{tool.label}</h3><p className="mt-1 flex-1 text-sm leading-6 text-muted-foreground">{tool.detail}</p><span className="mt-4 text-xs font-semibold text-primary">Open workspace →</span></CardContent></Card></Link>)}</div></section>
    </div>
  );
}
