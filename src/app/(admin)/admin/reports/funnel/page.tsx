"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, TrendingDown, TrendingUp, Filter } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";

interface FunnelStage {
  stage: string;
  count: number;
  conversionRate: number;
}

interface FunnelData {
  dateRange: { from: string; to: string };
  stages: FunnelStage[];
  totalAtTop: number;
  totalAtBottom: number;
  overallConversionRate: number;
}

export default function FunnelDashboardPage() {
  const [data, setData] = React.useState<FunnelData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [from, setFrom] = React.useState(thirtyDaysAgo);
  const [to, setTo] = React.useState(today);

  const fetchFunnel = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics/funnel?from=${from}&to=${to}`, { credentials: "include" });
      const json = await res.json();
      if (!res.ok) setError(json.error || "Failed to load");
      else setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  React.useEffect(() => { fetchFunnel(); }, [fetchFunnel]);

  const maxCount = data?.stages[0]?.count ?? 1;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Analytics"
        title="Booking conversion funnel"
        description="Track how visitors move from search to confirmed booking. Identify drop-off points to optimise the conversion rate."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Reports", href: "/admin/reports" }, { label: "Funnel" }]}
      />

      {/* Date range filter */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label htmlFor="from" className="text-xs">From</Label>
            <Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="to" className="text-xs">To</Label>
            <Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
          </div>
          <Button size="sm" onClick={fetchFunnel} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
            Apply
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {loading && (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      )}

      {!loading && data && (
        <>
          {/* Summary cards */}
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Total at top of funnel</p>
                <p className="text-2xl font-bold mt-1">{data.totalAtTop.toLocaleString()}</p>
                <p className="text-xs text-muted-foreground mt-1">searches performed</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Confirmed bookings</p>
                <p className="text-2xl font-bold mt-1">{data.totalAtBottom.toLocaleString()}</p>
                <p className="text-xs text-muted-foreground mt-1">at bottom of funnel</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Overall conversion rate</p>
                <p className="text-2xl font-bold mt-1 flex items-center gap-1">
                  {data.overallConversionRate}%
                  {data.overallConversionRate > 5 ? (
                    <TrendingUp className="h-5 w-5 text-success" />
                  ) : (
                    <TrendingDown className="h-5 w-5 text-warning" />
                  )}
                </p>
                <p className="text-xs text-muted-foreground mt-1">search → booking</p>
              </CardContent>
            </Card>
          </div>

          {/* Funnel visualization */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Funnel stages</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.stages.map((stage, i) => {
                const widthPct = maxCount > 0 ? (stage.count / maxCount) * 100 : 0;
                const dropoff = i > 0
                  ? data.stages[i - 1]!.count > 0
                    ? ((data.stages[i - 1]!.count - stage.count) / data.stages[i - 1]!.count) * 100
                    : 0
                  : 0;

                return (
                  <div key={stage.stage} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium capitalize">{stage.stage}</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono">{stage.count.toLocaleString()}</span>
                        <Badge variant="outline" className="text-xs">{stage.conversionRate}%</Badge>
                        {i > 0 && dropoff > 0 && (
                          <span className="text-xs text-destructive">
                            ↓ {Math.round(dropoff * 10) / 10}% drop
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="h-8 rounded-md bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Insights */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Insights</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              {data.overallConversionRate > 8 && (
                <p>✅ Conversion rate is above 8% — healthy for a Nigerian marketplace.</p>
              )}
              {data.overallConversionRate < 5 && data.totalAtTop > 100 && (
                <p>⚠️ Conversion rate is below 5%. Review the funnel stages for the biggest drop-off.</p>
              )}
              {data.totalAtTop < 100 && (
                <p>ℹ️ Low traffic — funnel data may not be statistically significant yet.</p>
              )}
              {data.stages.find(s => s.stage === "hold placed" && s.count === 0) && (
                <p>⚠️ No holds placed in this period. Check that the booking flow is working.</p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
