"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface BookingRow {
  id: string;
  reference: string;
  status: string;
  student_id: string;
  property_id: string;
  check_in_date: string | null;
  check_out_date: string | null;
  created_at: string;
  booking_cost_breakdowns?: { total_kobo: number } | { total_kobo: number }[] | null;
}

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }

function unwrap<T>(v: T | T[] | null | undefined): T | null {
  if (v == null) return null;
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

const STATUS_COLORS: Record<string, string> = {
  confirmed: "default",
  checked_in: "default",
  occupied: "default",
  completed: "default",
  pending_payment: "secondary",
  payment_processing: "secondary",
  draft: "secondary",
  cancelled: "destructive",
  expired: "destructive",
};

export default function AdminBookingsPage() {
  const [bookings, setBookings] = React.useState<BookingRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      params.set("limit", "50");
      const res = await fetch(`/api/v1/admin/bookings?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: BookingRow[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setBookings(json?.data ?? []);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, [statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Admin" title="Bookings" description="Browse and monitor all bookings on the platform." />

      <div className="flex items-center gap-2 flex-wrap">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-input bg-background px-3 py-2 text-sm">
          <option value="">All statuses</option>
          <option value="pending_payment">Pending payment</option>
          <option value="payment_processing">Payment processing</option>
          <option value="confirmed">Confirmed</option>
          <option value="checked_in">Checked in</option>
          <option value="occupied">Occupied</option>
          <option value="checked_out">Checked out</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error}
        </CardContent></Card>
      ) : bookings.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          <Calendar className="mx-auto mb-2 h-8 w-8 opacity-50" aria-hidden />
          No bookings found.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => {
            const cost = unwrap(b.booking_cost_breakdowns);
            return (
              <Card key={b.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">{b.reference ?? b.id.slice(0, 8)}</p>
                      <Badge variant={(STATUS_COLORS[b.status] as any) ?? "secondary"}>{b.status.replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {b.check_in_date && b.check_out_date ? `${b.check_in_date} → ${b.check_out_date}` : "Dates not set"}
                      {" · "}{new Date(b.created_at).toLocaleDateString()}
                      {cost && ` · ${koboToNaira(cost.total_kobo)}`}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
