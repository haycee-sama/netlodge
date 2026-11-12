"use client";
import * as React from "react";
import { Loader2, AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface ReconData {
  unallocated_bookings: { id: string; reference: string; status: string; created_at: string }[];
  payment_exceptions: { id: string; reference: string; booking_id: string; reconciliation_status: string; reconciliation_notes: string | null }[];
  pending_payout_reviews: { id: string; request_user_id: string; party_type: string; amount_kobo: number; status: string }[];
  total_exceptions: number;
}

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }

export default function ReconciliationPage() {
  const [data, setData] = React.useState<ReconData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/finance/reconciliation", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: ReconData; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setData(json?.data ?? null);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Finance" title="Reconciliation" description="Payment-to-booking and booking-to-ledger reconciliation. Read-only — no silent corrections." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> : data ? (
        <div className="space-y-4">
          <Card><CardContent className="p-4"><p className="text-3xl font-bold">{data.total_exceptions}</p><p className="text-sm text-muted-foreground">Total exceptions</p></CardContent></Card>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Unallocated bookings ({data.unallocated_bookings.length})</h2>
            <p className="text-xs text-muted-foreground">Confirmed bookings without a financial allocation record.</p>
            {data.unallocated_bookings.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.unallocated_bookings.map(b => (
              <Card key={b.id}><CardContent className="p-3"><p className="text-sm font-medium">{b.reference}</p><p className="text-xs text-muted-foreground">{b.status} · {new Date(b.created_at).toLocaleString()}</p></CardContent></Card>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Payment exceptions ({data.payment_exceptions.length})</h2>
            <p className="text-xs text-muted-foreground">Successful payments with reconciliation_status ≠ ok.</p>
            {data.payment_exceptions.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.payment_exceptions.map(e => (
              <Card key={e.id}><CardContent className="p-3"><p className="text-sm font-medium">{e.reference}</p><p className="text-xs text-muted-foreground">{e.reconciliation_status}{e.reconciliation_notes ? ` · ${e.reconciliation_notes}` : ""}</p></CardContent></Card>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-semibold">Pending payout reviews ({data.pending_payout_reviews.length})</h2>
            {data.pending_payout_reviews.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : data.pending_payout_reviews.map(p => (
              <Card key={p.id}><CardContent className="p-3"><p className="text-sm font-medium">{koboToNaira(p.amount_kobo)}</p><p className="text-xs text-muted-foreground">{p.party_type} · {p.status}</p></CardContent></Card>
            ))}
          </section>
        </div>
      ) : null}
    </div>
  );
}
