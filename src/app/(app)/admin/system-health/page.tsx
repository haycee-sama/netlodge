"use client";
import * as React from "react";
import { Loader2, AlertCircle, Activity, Shield, Database, Clock, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface HealthData {
  database: Record<string, number>;
  pending: Record<string, number>;
  recent_critical_events: { action: string; actor_user_id: string; resource_type: string; severity: string; created_at: string }[];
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

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Admin"
        title="System health"
        description="Platform health metrics, operational pending items, and recent security events."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : !data ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No data available.</CardContent></Card>
      ) : (
        <div className="space-y-6">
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
