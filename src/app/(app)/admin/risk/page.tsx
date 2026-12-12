"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, Flag, AlertTriangle, ArrowUpCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader, AdminPageLoading } from "@/components/admin/admin-page-components";

interface RiskFlag { id: string; reference: string; category: string; severity: string; status: string; title: string; created_at: string }

export default function RiskDashboardPage() {
  const [flags, setFlags] = React.useState<RiskFlag[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("open");
  const requestSequence = React.useRef(0);
  const controllerRef = React.useRef<AbortController | null>(null);

  const load = React.useCallback(async () => {
    const requestId = ++requestSequence.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/v1/admin/risk/flags?${params}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null) as { data?: RiskFlag[]; error?: { message?: string } } | null;
      if (requestId !== requestSequence.current) return;
      if (!res.ok || !Array.isArray(json?.data)) {
        throw new Error(json?.error?.message ?? `Risk flags are unavailable (HTTP ${res.status}).`);
      }
      setFlags(json.data);
    } catch (cause) {
      if (requestId !== requestSequence.current || controller.signal.aborted && cause instanceof Error && cause.name === "AbortError") {
        if (requestId === requestSequence.current && cause instanceof Error && cause.name === "AbortError") setError("Risk flags took too long to load.");
        else return;
      } else setError(cause instanceof Error ? cause.message : "Could not connect to NetLodge.");
    } finally {
      window.clearTimeout(timeout);
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => { void load(); return () => controllerRef.current?.abort(); }, [load]);

  const counts = {
    open: flags.filter(f => f.status === "open").length,
    escalated: flags.filter(f => f.status === "escalated").length,
    critical: flags.filter(f => f.severity === "critical").length,
  };

  if (loading) return <AdminPageLoading title="Risk intelligence" description="Loading open cases, escalations and security signals." />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Risk" title="Risk dashboard" description="Risk flag overview and investigation queue." />
      {error ? <Card><CardContent className="flex flex-col items-start justify-between gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>Try again</Button></CardContent></Card> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Card className="rounded-2xl border-border/70 shadow-sm"><CardContent className="flex items-center gap-4 p-5"><Flag className="h-5 w-5 text-amber-500" aria-hidden /><div><p className="font-display text-3xl font-bold tracking-tight tabular-nums">{counts.open}</p><p className="text-xs text-muted-foreground">Open flags</p></div></CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3"><ArrowUpCircle className="h-5 w-5 text-red-500" aria-hidden /><div><p className="text-2xl font-bold">{counts.escalated}</p><p className="text-xs text-muted-foreground">Escalated</p></div></CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3"><AlertTriangle className="h-5 w-5 text-destructive" aria-hidden /><div><p className="text-2xl font-bold">{counts.critical}</p><p className="text-xs text-muted-foreground">Critical severity</p></div></CardContent></Card>
          </div>

          <div className="flex items-center gap-2">
            <select aria-label="Filter risk flags by status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="rounded border border-input bg-background px-2 py-1 text-sm">
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
              <option value="escalated">Escalated</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>

          {flags.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No risk flags match this filter.</CardContent></Card> : (
            <div className="space-y-3">
              {flags.map(f => (
                <Card key={f.id} className="rounded-2xl border-border/70 shadow-sm transition-all hover:border-primary/25 hover:shadow-md">
                  <CardContent className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{f.reference}</span>
                        <Badge variant={f.severity === "critical" ? "destructive" : f.severity === "high" ? "default" : "secondary"}>{f.severity}</Badge>
                        <Badge variant={f.status === "escalated" ? "destructive" : f.status === "resolved" || f.status === "dismissed" ? "outline" : "secondary"}>{f.status}</Badge>
                      </div>
                      <p className="truncate text-sm">{f.title}</p>
                      <p className="text-xs text-muted-foreground">{f.category.replace(/_/g," ")} · {new Date(f.created_at).toLocaleString()}</p>
                    </div>
                    <Link href={`/admin/risk/flags/${f.id}`} className="text-sm text-primary underline">Open</Link>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
