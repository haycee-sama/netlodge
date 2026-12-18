"use client";
import * as React from "react";
import { Loader2, AlertCircle, Activity, Shield, Database, Clock, RefreshCw, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface HealthData {
  database: Record<string, number>;
  pending: Record<string, number>;
  recent_critical_events: { action: string; actor_user_id: string; resource_type: string; severity: string; created_at: string }[];
  security_events: { id: string; category: string; outcome: string; severity: string; description: string; actor_user_id: string | null; resource_type: string | null; created_at: string }[];
  storage_buckets: { id: string; name: string; public: boolean }[];
  configuration: { payouts_enabled: boolean; environment: string };
  checked_at: string;
}

export default function SystemHealthPage() {
  const [data, setData] = React.useState<HealthData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/system-health", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: HealthData; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setData(json?.data ?? null);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void load();
    const interval = window.setInterval(() => { void load(); }, 60_000);
    return () => window.clearInterval(interval);
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="System health"
        description="Platform health metrics, operational pending items, and recent security events."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading && !data ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error && !data ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : !data ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No data available.</CardContent></Card>
      ) : (
        <div className="space-y-6">
          {error ? <Card><CardContent className="p-3 text-sm text-amber-700 dark:text-amber-300">Refresh failed. Showing the last successful snapshot: {error}</CardContent></Card> : null}
          <p className="text-xs text-muted-foreground">{loading ? "Refreshing…" : "Automatically refreshed every 60 seconds"} · Last successful check {new Date(data.checked_at).toLocaleTimeString("en-NG")}</p>
          {/* Configuration */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Shield className="h-5 w-5" aria-hidden /> Configuration</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Payouts Enabled</p>
                <Badge variant={data.configuration.payouts_enabled ? "default" : "secondary"}>{data.configuration.payouts_enabled ? "Enabled" : "Disabled"}</Badge>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Environment</p>
                <p className="text-sm font-medium">{data.configuration.environment}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Checked At</p>
                <p className="text-sm font-medium">{new Date(data.checked_at).toLocaleString()}</p>
              </div>
            </CardContent>
          </Card>

          {/* Database stats */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Database className="h-5 w-5" aria-hidden /> Database</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {Object.entries(data.database).map(([key, value]) => (
                <div key={key} className="space-y-1">
                  <p className="text-xs text-muted-foreground capitalize">{key.replace(/_/g, " ")}</p>
                  <p className="text-2xl font-bold">{value.toLocaleString()}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Pending operational items */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Clock className="h-5 w-5" aria-hidden /> Pending Items</CardTitle></CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {Object.entries(data.pending).map(([key, value]) => (
                <div key={key} className="space-y-1">
                  <p className="text-xs text-muted-foreground capitalize">{key.replace(/_/g, " ")}</p>
                  <p className={`text-2xl font-bold ${value > 0 ? "text-amber-600" : ""}`}>{value.toLocaleString()}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Dedicated security investigation feed */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="h-5 w-5 text-amber-600" aria-hidden /> Unresolved security alerts</CardTitle><p className="text-xs text-muted-foreground">Events without an analyst disposition. Review these alongside the immutable audit trail.</p></CardHeader>
            <CardContent className="space-y-3">
              {data.security_events.length === 0 ? <p className="text-sm text-muted-foreground">No unresolved security events were returned.</p> : data.security_events.map(event => (
                <div key={event.id} className="flex flex-col gap-2 border-b border-border/70 pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><Badge variant={event.severity === "critical" ? "destructive" : event.severity === "warning" ? "outline" : "secondary"}>{event.severity}</Badge><span className="text-xs font-semibold">{event.category.replace(/_/g, " ")}</span><Badge variant="outline">{event.outcome}</Badge></div>
                    <p className="mt-1 text-sm">{event.description}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{event.resource_type ?? "Platform"} · Actor {event.actor_user_id ? event.actor_user_id.slice(0, 8) : "System"}</p>
                  </div>
                  <time className="shrink-0 text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString("en-NG")}</time>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Storage buckets */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Database className="h-5 w-5" aria-hidden /> Storage Buckets</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {data.storage_buckets.map((b) => (
                <div key={b.id} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
                  <p className="text-sm font-medium">{b.name}</p>
                  <Badge variant={b.public ? "default" : "secondary"}>{b.public ? "Public" : "Private"}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Recent critical events */}
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Activity className="h-5 w-5" aria-hidden /> Recent Critical Events</CardTitle></CardHeader>
            <CardContent>
              {data.recent_critical_events.length === 0 ? (
                <p className="text-sm text-muted-foreground">No critical events recorded.</p>
              ) : (
                <div className="space-y-2">
                  {data.recent_critical_events.map((e, i) => (
                    <div key={i} className="flex items-center justify-between border-b border-border pb-2 last:border-0">
                      <div>
                        <p className="text-sm font-medium">{e.action}</p>
                        <p className="text-xs text-muted-foreground">{e.resource_type} · {new Date(e.created_at).toLocaleString()}</p>
                      </div>
                      <Badge variant="destructive">{e.severity}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
