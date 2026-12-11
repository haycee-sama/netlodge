"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface Booking { id: string; reference: string; status: string; check_in_date: string; check_out_date: string; properties?: { id: string; name: string; slug: string } | null }

function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" ? "destructive" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "destructive"}>{s.replace(/_/g," ")}</Badge>;
}

export default function AgentBookingsPage() {
  const [bookings, setBookings] = React.useState<Booking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const res = await fetch("/api/v1/agent/bookings", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Booking[]; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load assigned bookings (HTTP ${res.status}).`);
        if (!Array.isArray(json?.data)) throw new Error("The booking service returned an incomplete response. Please try again.");
        if (active) setBookings(json.data);
      } catch (cause) {
        if (!active) return;
        setError(timedOut
          ? "Loading assigned bookings took too long. Please try again."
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
  }, [reloadKey]);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Bookings" title="Assigned bookings" description="Bookings for properties with an active assignment. Booking changes remain with the landlord unless a delegated operation is explicitly enabled." />
      {error ? <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card> :
       bookings.length === 0 ? <EmptyState icon={<Calendar className="h-5 w-5" aria-hidden />} title="No bookings" description="Bookings for your assigned properties will appear here." /> :
       <div className="space-y-3">{bookings.map(b => (
         <Card key={b.id}><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
           <div className="min-w-0 space-y-1">
             <p className="text-sm font-medium">{b.reference}</p>
             <p className="text-xs text-muted-foreground">{b.check_in_date} to {b.check_out_date}</p>
             {b.properties?.id ? (
               <Link href={`/agent/properties/${b.properties.id}`} className="inline-flex max-w-full items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                 Property: <span className="truncate">{b.properties.name}</span>
               </Link>
             ) : <p className="text-xs text-muted-foreground">Property details unavailable</p>}
           </div>
           <div className="flex items-center gap-2">
             {statusBadge(b.status)}
             {b.properties?.id && <Button asChild size="sm" variant="outline"><Link href={`/agent/properties/${b.properties.id}`}>Open property</Link></Button>}
           </div>
         </CardContent></Card>
       ))}</div>}
    </div>
  );
}
