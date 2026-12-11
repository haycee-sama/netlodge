"use client";

import * as React from "react";
import { AlertTriangle, ArrowUpCircle, Inbox, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface QueueData {
  overdue: { id: string; reference: string; subject: string; priority: string; status: string; assigned_to: string | null; sla_due_at: string; created_at: string }[];
  escalated: { id: string; reference: string; subject: string; priority: string; status: string; assigned_to: string | null; escalated_by: string | null; created_at: string; updated_at: string }[];
  unassigned: { id: string; reference: string; subject: string; priority: string; status: string; category: string; created_at: string }[];
  counts: { overdue: number; escalated: number; unassigned: number };
}

export default function SupervisorEscalationsPage() {
  const [data, setData] = React.useState<QueueData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/v1/support/operations/queue", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: QueueData; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load support queue (HTTP ${res.status}).`);
        if (!json?.data || !Array.isArray(json.data.overdue) || !Array.isArray(json.data.escalated) || !Array.isArray(json.data.unassigned) || !json.data.counts) {
          throw new Error("Support queue returned incomplete workload data.");
        }
        if (active) setData(json.data);
      } catch (cause) {
        if (!active) return;
        setError(timedOut ? "Loading the support queue took too long." : cause instanceof Error ? cause.message : "Could not load support queue.");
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

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Supervisor" title="Escalations and overdue" description="Overdue, escalated, and unassigned tickets requiring supervisor attention." />

      {error ? <Card><CardContent className="p-6 text-sm text-destructive"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><span>{error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></div></CardContent></Card> : data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4 flex items-center gap-3"><AlertTriangle className="h-5 w-5 text-destructive" aria-hidden /><div><p className="text-2xl font-bold">{data.counts.overdue}</p><p className="text-xs text-muted-foreground">Overdue</p></div></CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3"><ArrowUpCircle className="h-5 w-5 text-amber-500" aria-hidden /><div><p className="text-2xl font-bold">{data.counts.escalated}</p><p className="text-xs text-muted-foreground">Escalated</p></div></CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3"><Inbox className="h-5 w-5 text-muted-foreground" aria-hidden /><div><p className="text-2xl font-bold">{data.counts.unassigned}</p><p className="text-xs text-muted-foreground">Unassigned</p></div></CardContent></Card>
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Overdue</h2>
            {data.overdue.length === 0 ? <p className="text-sm text-muted-foreground">No overdue tickets.</p> : data.overdue.map(t => (
              <Card key={t.id}><CardContent className="flex items-center justify-between p-3">
                <div><p className="text-sm font-medium">{t.reference}</p><p className="text-xs text-muted-foreground">{t.subject} · SLA: {new Date(t.sla_due_at).toLocaleString()}</p></div>
                <Badge variant="destructive">{t.priority}</Badge>
              </CardContent></Card>
            ))}
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Escalated</h2>
            {data.escalated.length === 0 ? <p className="text-sm text-muted-foreground">No escalated tickets.</p> : data.escalated.map(t => (
              <Card key={t.id}><CardContent className="flex items-center justify-between p-3">
                <div><p className="text-sm font-medium">{t.reference}</p><p className="text-xs text-muted-foreground">{t.subject} · {new Date(t.updated_at).toLocaleString()}</p></div>
                <Badge variant="destructive">escalated</Badge>
              </CardContent></Card>
            ))}
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Unassigned</h2>
            {data.unassigned.length === 0 ? <p className="text-sm text-muted-foreground">No unassigned tickets.</p> : data.unassigned.map(t => (
              <Card key={t.id}><CardContent className="flex items-center justify-between p-3">
                <div><p className="text-sm font-medium">{t.reference}</p><p className="text-xs text-muted-foreground">{t.subject} · {t.category.replace(/_/g," ")}</p></div>
                <Badge variant="secondary">{t.priority}</Badge>
              </CardContent></Card>
            ))}
          </section>
        </div>
      ) : null}
    </div>
  );
}
