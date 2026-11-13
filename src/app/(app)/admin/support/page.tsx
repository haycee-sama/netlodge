"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Ticket, ArrowUpCircle, BarChart3, Users } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";

export default function AdminSupportDashboardPage() {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [stats, setStats] = React.useState({ open: 0, escalated: 0, unassigned: 0, overdue: 0 });

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/support/operations/queue", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: { overdue?: unknown[]; escalated?: unknown[]; unassigned?: unknown[] } } | null;
        if (res.ok && json?.data) {
          setStats({
            open: (json.data.overdue?.length ?? 0) + (json.data.escalated?.length ?? 0) + (json.data.unassigned?.length ?? 0),
            escalated: json.data.escalated?.length ?? 0,
            unassigned: json.data.unassigned?.length ?? 0,
            overdue: json.data.overdue?.length ?? 0,
          });
        }
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const statCards = [
    { label: "Open tickets", value: stats.open, icon: <Ticket className="h-4 w-4" aria-hidden />, href: "/admin/support/tickets" },
    { label: "Escalated", value: stats.escalated, icon: <ArrowUpCircle className="h-4 w-4" aria-hidden />, href: "/admin/support/escalations" },
    { label: "Unassigned", value: stats.unassigned, icon: <Users className="h-4 w-4" aria-hidden /> },
    { label: "Overdue (SLA)", value: stats.overdue, icon: <AlertCircle className="h-4 w-4" aria-hidden /> },
  ];

  const quickLinks = [
    { label: "Ticket queue", href: "/admin/support/tickets", icon: <Ticket className="h-4 w-4" aria-hidden /> },
    { label: "Escalations", href: "/admin/support/escalations", icon: <ArrowUpCircle className="h-4 w-4" aria-hidden /> },
    { label: "Reports", href: "/admin/support/reports", icon: <BarChart3 className="h-4 w-4" aria-hidden /> },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Support" title="Support dashboard" description="Customer support overview and ticket management." />
      {error && <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {statCards.map(s => (
          <Link key={s.label} href={s.href ?? "#"}>
            <Card className="transition-colors hover:bg-muted/30">
              <CardContent className="p-3">
                <div className="flex items-center gap-1.5 text-muted-foreground">{s.icon}<span className="text-xs">{s.label}</span></div>
                <p className="mt-1 text-lg font-bold">{s.value}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {quickLinks.map(l => (
          <Link key={l.href} href={l.href}>
            <Card className="transition-colors hover:bg-muted/30">
              <CardContent className="flex items-center gap-3 p-4">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">{l.icon}</div>
                <span className="text-sm font-medium">{l.label}</span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
