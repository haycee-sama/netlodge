"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar, ChevronRight, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface BookingListItem {
  id: string;
  reference: string;
  status: string;
  check_in_date: string;
  check_out_date: string;
  rental_period: string;
  hold_expires_at: string | null;
  created_at: string;
  cancelled_at: string | null;
  student_id: string;
  properties: { id: string; name: string; slug: string } | null;
  booking_items: { unit_name_snapshot: string }[];
  booking_cost_breakdowns: { total_kobo: number; currency: string }[];
}

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "payment_processing", label: "Payment processing" },
  { value: "confirmed", label: "Confirmed" },
  { value: "checked_in", label: "Checked in" },
  { value: "occupied", label: "Occupied" },
  { value: "checked_out", label: "Checked out" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
] as const;

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    confirmed: "default", checked_in: "default", occupied: "default", completed: "default",
    checked_out: "secondary", pending_payment: "outline", payment_processing: "outline",
    draft: "secondary", cancelled: "destructive", expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

function fmtDate(d: string): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function LandlordBookingsPage() {
  const [bookings, setBookings] = React.useState<BookingListItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const url = new URL("/api/v1/landlord/bookings", window.location.origin);
        if (statusFilter !== "all") url.searchParams.set("status", statusFilter);
        const res = await fetch(url.toString(), {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: BookingListItem[]; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load bookings (HTTP ${res.status}).`);
        if (!Array.isArray(json?.data)) throw new Error("The booking service returned an incomplete response. Please try again.");
        if (active) setBookings(json.data);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error && cause.name === "AbortError"
          ? "Loading bookings took too long. Please try again."
          : cause instanceof Error ? cause.message : "Could not connect to NetLodge. Check your connection and try again.");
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
  }, [statusFilter, reloadKey]);

  function onFilterChange(v: string) {
    setStatusFilter(v);
  }

  if (loading && bookings.length === 0) return <div className="flex items-center justify-center py-12" role="status" aria-label="Loading bookings"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Bookings"
        title="Property bookings"
        description="Bookings for your properties."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={statusFilter} onValueChange={onFilterChange}>
              <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>
          </div>
        }
      />

      {error && bookings.length === 0 ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><button type="button" onClick={() => setReloadKey(value => value + 1)} className="rounded-md border px-3 py-2 text-sm font-medium text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Try again</button></CardContent></Card>
      ) : bookings.length === 0 ? (
        <EmptyState icon={<Calendar className="h-5 w-5" aria-hidden />} title="No bookings" description={statusFilter === "all" ? "Bookings will appear here when students book your properties." : `No ${statusFilter.replace(/_/g, " ")} bookings found.`} />
      ) : (
        <div className="space-y-3">
          {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden />}{error ? `Showing the last successful booking list. ${error}` : "Refreshing bookings…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : null}</div>}
          {bookings.map(b => {
            const total = b.booking_cost_breakdowns?.[0]?.total_kobo ?? 0;
            const propName = b.properties?.name ?? "Unknown property";
            const unitNames = (b.booking_items ?? []).map(i => i.unit_name_snapshot).join(", ");
            return (
              <Link key={b.id} href={`/landlord/bookings/${b.id}`}>
                <Card className="transition-colors hover:bg-muted/30">
                  <CardContent className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{b.reference}</span>
                        {statusBadge(b.status)}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{propName}{unitNames && <span className="mx-1">&middot;</span>}{unitNames}</p>
                      <p className="text-xs text-muted-foreground">{fmtDate(b.check_in_date)} → {fmtDate(b.check_out_date)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {total > 0 && <span className="text-sm font-medium whitespace-nowrap">{koboToNaira(total)}</span>}
                      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
