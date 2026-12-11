"use client";
import * as React from "react";
import Link from "next/link";
import { AlertCircle, Building2, Users, Calendar, DoorOpen, Star, LifeBuoy } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AdminPageHeader as PageHeader, AdminPageLoading } from "@/components/admin/admin-page-components";

interface Data {
  properties: Record<string, number>;
  users: { total: number; active: number };
  bookings: Record<string, number>;
  units: { total: number; available: number };
  reviews: { published: number; hidden: number };
  support_tickets_open: number;
}

export default function OperationsDashboardPage() {
  const [data, setData] = React.useState<Data | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/v1/admin/operations/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Data; error?: { message?: string } } | null;
        if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? "Operations overview is unavailable (HTTP " + res.status + ").");
        if (active) setData(json.data);
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error && cause.name === "AbortError"
          ? "This page took too long to load."
          : cause instanceof Error ? cause.message : "Could not connect to NetLodge. Check your connection and try again.");
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [reloadKey]);

  if (loading) return <AdminPageLoading title="Marketplace operations" description="Loading platform activity, inventory health and booking operations." />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Operations" title="Operations dashboard" description="Marketplace monitoring and operational overview." />
      {error ? <Card><CardContent className="flex flex-col items-start justify-between gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Try again</Button></CardContent></Card> : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={<Users className="h-4 w-4" />} label="Total users" value={data.users.total} />
            <Stat icon={<Users className="h-4 w-4" />} label="Active users" value={data.users.active} />
            <Stat icon={<Building2 className="h-4 w-4" />} label="Published properties" value={data.properties.published ?? 0} />
            <Stat icon={<DoorOpen className="h-4 w-4" />} label="Available units" value={data.units.available} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={<Calendar className="h-4 w-4" />} label="Confirmed bookings" value={data.bookings.confirmed ?? 0} />
            <Stat icon={<Calendar className="h-4 w-4" />} label="Pending bookings" value={(data.bookings.pending_payment ?? 0) + (data.bookings.payment_processing ?? 0)} />
            <Stat icon={<Star className="h-4 w-4" />} label="Published reviews" value={data.reviews.published} />
            <Stat icon={<LifeBuoy className="h-4 w-4" />} label="Open tickets" value={data.support_tickets_open} />
          </div>
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardContent className="p-5">
            <p className="text-sm font-semibold mb-2">Properties by status</p>
            {Object.entries(data.properties).map(([k,v]) => <div key={k} className="flex justify-between text-sm"><span className="text-muted-foreground">{k.replace(/_/g," ")}</span><span>{v}</span></div>)}
          </CardContent></Card>
          <Card><CardContent className="p-4">
            <p className="text-sm font-semibold mb-2">Bookings by status</p>
            {Object.entries(data.bookings).map(([k,v]) => <div key={k} className="flex justify-between text-sm"><span className="text-muted-foreground">{k.replace(/_/g," ")}</span><span>{v}</span></div>)}
          </CardContent></Card>
        </>
      ) : null}
    </div>
  );
}
function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return <Card className="h-full rounded-2xl border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"><CardContent className="space-y-3 p-5"><div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div><p className="font-display text-2xl font-bold tracking-tight tabular-nums">{value.toLocaleString("en-NG")}</p></CardContent></Card>;
}
