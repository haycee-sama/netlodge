"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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

  async function load(status: string) {
    setLoading(true); setError(null);
    try {
      const url = new URL("/api/v1/landlord/bookings", window.location.origin);
      if (status !== "all") url.searchParams.set("status", status);
      const res = await fetch(url.toString(), { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: BookingListItem[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setBookings(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load("all"); }, []);

  function onFilterChange(v: string) {
    setStatusFilter(v);
    load(v);
  }

  if (loading && bookings.length === 0) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Bookings"
        title="Property bookings"
        description="Bookings for your properties."
        actions={
          <Select value={statusFilter} onValueChange={onFilterChange}>
            <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        }
      />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : bookings.length === 0 ? (
        <EmptyState icon={<Calendar className="h-5 w-5" aria-hidden />} title="No bookings" description={statusFilter === "all" ? "Bookings will appear here when students book your properties." : `No ${statusFilter.replace(/_/g, " ")} bookings found.`} />
      ) : (
        <div className="space-y-3">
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
