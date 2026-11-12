"use client";
import * as React from "react";
import { Loader2, AlertCircle, Calendar } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface Booking { id: string; reference: string; status: string; check_in_date: string; check_out_date: string }

function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" ? "destructive" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "destructive"}>{s.replace(/_/g," ")}</Badge>;
}

export default function AgentBookingsPage() {
  const [bookings, setBookings] = React.useState<Booking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/agent/bookings", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Booking[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setBookings(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Bookings" title="Assigned bookings" description="Bookings for properties you manage." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       bookings.length === 0 ? <EmptyState icon={<Calendar className="h-5 w-5" aria-hidden />} title="No bookings" description="Bookings for your assigned properties will appear here." /> :
       <div className="space-y-3">{bookings.map(b => (
         <Card key={b.id}><CardContent className="flex items-center justify-between gap-3 p-4">
           <div><p className="text-sm font-medium">{b.reference}</p><p className="text-xs text-muted-foreground">{b.check_in_date} to {b.check_out_date}</p></div>
           {statusBadge(b.status)}
         </CardContent></Card>
       ))}</div>}
    </div>
  );
}
