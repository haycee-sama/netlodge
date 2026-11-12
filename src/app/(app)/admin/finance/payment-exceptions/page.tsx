"use client";
import * as React from "react";
import { Loader2, AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface ExceptionsData {
  reconciliation_exceptions: { id: string; reference: string; booking_id: string; amount_kobo: number; status: string; reconciliation_status: string; created_at: string }[];
  unallocated_payments: { id: string; reference: string; booking_id: string; amount_kobo: number; created_at: string }[];
  bookings_without_payment: { id: string; reference: string; status: string; created_at: string }[];
  counts: { reconciliation_exceptions: number; unallocated_payments: number; bookings_without_payment: number };
}

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }

export default function PaymentExceptionsPage() {
  const [data, setData] = React.useState<ExceptionsData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/finance/payment-exceptions", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: ExceptionsData; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Finance" title="Payment exceptions" description="Payment anomalies requiring investigation." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive">{error}</CardContent></Card> : data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{data.counts.reconciliation_exceptions}</p><p className="text-xs text-muted-foreground">Reconciliation exceptions</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{data.counts.unallocated_payments}</p><p className="text-xs text-muted-foreground">Unallocated payments</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-2xl font-bold">{data.counts.bookings_without_payment}</p><p className="text-xs text-muted-foreground">Bookings without payment</p></CardContent></Card>
          </div>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Reconciliation exceptions</h2>
            {data.reconciliation_exceptions.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.reconciliation_exceptions.map(e => (
              <Card key={e.id}><CardContent className="flex items-center justify-between p-3">
                <div><p className="text-sm font-medium">{e.reference}</p><p className="text-xs text-muted-foreground">{koboToNaira(e.amount_kobo)} · {new Date(e.created_at).toLocaleString()}</p></div>
                <Badge variant="destructive">{e.reconciliation_status}</Badge>
              </CardContent></Card>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Unallocated payments</h2>
            {data.unallocated_payments.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.unallocated_payments.map(e => (
              <Card key={e.id}><CardContent className="p-3"><p className="text-sm font-medium">{e.reference}</p><p className="text-xs text-muted-foreground">{koboToNaira(e.amount_kobo)} · {new Date(e.created_at).toLocaleString()}</p></CardContent></Card>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Bookings without successful payment</h2>
            {data.bookings_without_payment.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.bookings_without_payment.map(e => (
              <Card key={e.id}><CardContent className="flex items-center justify-between p-3">
                <div><p className="text-sm font-medium">{e.reference}</p><p className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()}</p></div>
                <Badge variant="secondary">{e.status}</Badge>
              </CardContent></Card>
            ))}
          </section>
        </div>
      ) : null}
    </div>
  );
}
