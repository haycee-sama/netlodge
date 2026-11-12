"use client";

import * as React from "react";
import { Loader2, BarChart3 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface Metrics {
  status_distribution: Record<string, number>;
  priority_distribution: Record<string, number>;
  category_distribution: Record<string, number>;
  avg_first_response_ms: number;
  avg_resolution_ms: number;
  resolved_sample_count: number;
  total_tickets: number;
}

function fmtDuration(ms: number): string {
  if (ms <= 0) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h`;
  const days = Math.round(hr / 24);
  return `${days}d`;
}

export default function SupervisorReportsPage() {
  const [metrics, setMetrics] = React.useState<Metrics | null>(null);
  const [workload, setWorkload] = React.useState<{ assigned_to: string; active_tickets: number; by_priority: Record<string, number> }[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    Promise.all([
      fetch("/api/v1/support/operations/metrics", { credentials: "include" }).then(r => r.json()),
      fetch("/api/v1/support/operations/workload", { credentials: "include" }).then(r => r.json()),
    ]).then(([m, w]) => {
      if (m.error) setError(m.error.message);
      else { setMetrics(m.data ?? null); setWorkload(w.data ?? []); }
    }).catch(() => setError("Network error")).finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Supervisor" title="Operational reports" description="Ticket distribution, staff workload, and performance metrics." />

      {error ? <Card><CardContent className="p-6 text-sm text-destructive">{error}</CardContent></Card> : metrics ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{metrics.total_tickets}</p><p className="text-xs text-muted-foreground">Total tickets</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{fmtDuration(metrics.avg_first_response_ms)}</p><p className="text-xs text-muted-foreground">Avg first response</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{fmtDuration(metrics.avg_resolution_ms)}</p><p className="text-xs text-muted-foreground">Avg resolution</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{metrics.resolved_sample_count}</p><p className="text-xs text-muted-foreground">Resolved sample</p></CardContent></Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card><CardContent className="p-4">
              <p className="text-sm font-semibold mb-2">By status</p>
              {Object.entries(metrics.status_distribution).map(([k,v]) => <div key={k} className="flex justify-between text-sm"><span className="text-muted-foreground">{k.replace(/_/g," ")}</span><span>{v}</span></div>)}
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <p className="text-sm font-semibold mb-2">By priority</p>
              {Object.entries(metrics.priority_distribution).map(([k,v]) => <div key={k} className="flex justify-between text-sm"><span className="text-muted-foreground">{k}</span><span>{v}</span></div>)}
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <p className="text-sm font-semibold mb-2">By category</p>
              {Object.entries(metrics.category_distribution).map(([k,v]) => <div key={k} className="flex justify-between text-sm"><span className="text-muted-foreground">{k.replace(/_/g," ")}</span><span>{v}</span></div>)}
            </CardContent></Card>
          </div>

          <Card>
            <CardContent className="p-4">
              <p className="text-sm font-semibold mb-2 flex items-center gap-2"><BarChart3 className="h-4 w-4" aria-hidden /> Staff workload (active tickets)</p>
              {workload.length === 0 ? <p className="text-sm text-muted-foreground">No active assignments.</p> : (
                <div className="space-y-2">
                  {workload.map(w => (
                    <div key={w.assigned_to} className="flex items-center justify-between border-b border-border pb-2">
                      <span className="text-sm font-mono">{w.assigned_to.slice(0,8)}</span>
                      <span className="text-sm font-bold">{w.active_tickets}</span>
                      <span className="text-xs text-muted-foreground">{Object.entries(w.by_priority).map(([k,v]) => `${k}:${v}`).join(" · ")}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
