"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Loader2, Filter, Trophy, AlertTriangle } from "lucide-react";
import { formatNgn } from "@/lib/utils/format";
import { AdminPageHeader } from "@/components/admin/admin-page-components";

interface LandlordRow {
  landlord_id: string;
  landlord_name: string;
  property_count: number;
  total_bookings: number;
  confirmed_bookings: number;
  cancelled_bookings: number;
  completed_bookings: number;
  acceptance_rate: number;
  avg_response_time_hours: number | null;
  dispute_count: number;
  dispute_rate: number;
  total_revenue_kobo: number;
  avg_rating: number | null;
}

interface PerformanceData {
  dateRange: { from: string; to: string };
  landlords: LandlordRow[];
  totalLandlords: number;
}

export default function LandlordPerformancePage() {
  const [data, setData] = React.useState<PerformanceData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [from, setFrom] = React.useState(thirtyDaysAgo);
  const [to, setTo] = React.useState(today);

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics/landlord-performance?from=${from}&to=${to}`, { credentials: "include" });
      const json = await res.json();
      if (!res.ok) setError(json.error || "Failed to load");
      else setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  React.useEffect(() => { fetchData(); }, [fetchData]);

  const topPerformer = data?.landlords[0];
  const bottomPerformer = data?.landlords[data.landlords.length - 1];
  const highDisputeLandlords = data?.landlords.filter(l => l.dispute_rate > 5) ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="Analytics"
        title="Landlord performance benchmarking"
        description="Compare landlord performance across bookings, revenue, acceptance rate, disputes, and ratings. Bottom performers flagged for review."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Reports", href: "/admin/reports" }, { label: "Landlords" }]}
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
          <Button size="sm" onClick={fetchData} disabled={loading}>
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
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Trophy className="h-3 w-3" /> Top performer
                </p>
                <p className="text-sm font-bold mt-1 truncate">{topPerformer?.landlord_name ?? "—"}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {topPerformer ? formatNgn(topPerformer.total_revenue_kobo) : "—"} revenue
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Total landlords</p>
                <p className="text-2xl font-bold mt-1">{data.totalLandlords}</p>
                <p className="text-xs text-muted-foreground mt-1">with bookings in period</p>
              </CardContent>
            </Card>
            <Card className={highDisputeLandlords.length > 0 ? "border-warning/40" : ""}>
              <CardContent className="p-4">
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <AlertTriangle className="h-3 w-3" /> High dispute rate
                </p>
                <p className="text-2xl font-bold mt-1">{highDisputeLandlords.length}</p>
                <p className="text-xs text-muted-foreground mt-1">landlords with &gt;5% dispute rate</p>
              </CardContent>
            </Card>
          </div>

          {/* Leaderboard table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Leaderboard (by revenue)</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">#</TableHead>
                      <TableHead>Landlord</TableHead>
                      <TableHead className="text-right">Properties</TableHead>
                      <TableHead className="text-right">Bookings</TableHead>
                      <TableHead className="text-right">Acceptance</TableHead>
                      <TableHead className="text-right">Disputes</TableHead>
                      <TableHead className="text-right">Dispute rate</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                      <TableHead className="text-right">Rating</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.landlords.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center text-sm text-muted-foreground py-8">
                          No landlord activity in this period.
                        </TableCell>
                      </TableRow>
                    ) : (
                      data.landlords.map((l, i) => (
                        <TableRow key={l.landlord_id}>
                          <TableCell className="font-mono text-xs">
                            {i === 0 && <Trophy className="inline h-3 w-3 text-warning mr-1" />}
                            {i + 1}
                          </TableCell>
                          <TableCell className="font-medium">{l.landlord_name}</TableCell>
                          <TableCell className="text-right">{l.property_count}</TableCell>
                          <TableCell className="text-right">
                            {l.confirmed_bookings}
                            <span className="text-xs text-muted-foreground"> / {l.total_bookings}</span>
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge variant={l.acceptance_rate > 80 ? "outline" : l.acceptance_rate < 50 ? "destructive" : "secondary"} className="text-xs">
                              {l.acceptance_rate}%
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">{l.dispute_count}</TableCell>
                          <TableCell className="text-right">
                            <Badge variant={l.dispute_rate > 5 ? "destructive" : "outline"} className="text-xs">
                              {l.dispute_rate}%
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">{formatNgn(l.total_revenue_kobo)}</TableCell>
                          <TableCell className="text-right">
                            {l.avg_rating !== null ? (
                              <span className="text-xs">⭐ {l.avg_rating}</span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* Flagged for review */}
          {highDisputeLandlords.length > 0 && (
            <Card className="border-warning/40 bg-warning/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-warning-foreground">
                  <AlertTriangle className="h-4 w-4" /> Flagged for review ({highDisputeLandlords.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-muted-foreground">These landlords have a dispute rate above 5%. Consider reaching out to understand the root cause.</p>
                <ul className="space-y-1">
                  {highDisputeLandlords.map((l) => (
                    <li key={l.landlord_id} className="flex items-center justify-between">
                      <span className="font-medium">{l.landlord_name}</span>
                      <span className="text-xs text-warning-foreground">
                        {l.dispute_count} disputes / {l.confirmed_bookings} bookings = {l.dispute_rate}%
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
