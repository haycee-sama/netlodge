"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, CreditCard, Download } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { formatNgn } from "@/lib/utils/format";

interface PaymentEntry {
  id: string;
  reference: string;
  status: string;
  amount_kobo: number;
  currency: string;
  created_at: string;
  booking_id: string;
  booking_reference?: string;
  property_name?: string;
}

export default function StudentPaymentsPage() {
  const [payments, setPayments] = React.useState<PaymentEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        // Fetch bookings, then extract payment info from each
        const res = await fetch("/api/v1/student/bookings?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Array<{ id: string; reference: string; status: string; property?: { name: string } | null; cost?: { total_kobo: number } | null }>; error?: { message?: string } } | null;
        if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); setLoading(false); return; }
        const bookings = json?.data ?? [];
        // For each booking with a cost, create a payment entry
        const entries: PaymentEntry[] = bookings
          .filter(b => b.cost)
          .map(b => ({
            id: b.id,
            reference: b.reference,
            status: b.status,
            amount_kobo: b.cost?.total_kobo ?? 0,
            currency: "NGN",
            created_at: b.reference, // Use reference as fallback; booking created_at not in response
            booking_id: b.id,
            booking_reference: b.reference,
            property_name: b.property?.name ?? "—",
          }));
        setPayments(entries);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const totalPaid = payments.filter(p => ["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(p.status)).reduce((s, p) => s + p.amount_kobo, 0);
  const totalPending = payments.filter(p => p.status === "pending_payment").reduce((s, p) => s + p.amount_kobo, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Payments" title="Payment history" description="Your booking payment transactions." />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : payments.length === 0 ? (
        <EmptyState icon={<CreditCard className="h-5 w-5" aria-hidden />} title="No payments yet" description="Your payment history will appear here after you book." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Card><CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Total paid</p>
              <p className="text-xl font-bold">{formatNgn(totalPaid)}</p>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Pending payment</p>
              <p className="text-xl font-bold">{formatNgn(totalPending)}</p>
            </CardContent></Card>
          </div>

          <div className="space-y-3">
            {payments.map(p => (
              <Card key={p.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.reference}</span>
                      <Badge variant={["confirmed", "checked_in", "completed"].includes(p.status) ? "default" : p.status === "cancelled" || p.status === "expired" ? "destructive" : "secondary"}>
                        {p.status.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{p.property_name}</p>
                    <p className="text-sm font-medium">{formatNgn(p.amount_kobo)}</p>
                  </div>
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/student/bookings/${p.booking_id}`}>View</Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Refund requests */}
      <RefundRequests />
    </div>
  );
}

function RefundRequests() {
  const [refunds, setRefunds] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    fetch("/api/v1/student/refunds", { credentials: "include" })
      .then(r => r.json())
      .then(d => { setRefunds(d.data ?? []); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading || refunds.length === 0) return null;

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Refund requests</h2>
      {refunds.map((r: any) => (
        <Card key={r.id}>
          <CardContent className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{r.reference}</span>
                <Badge variant={r.status === "resolved" || r.status === "closed" ? "default" : "secondary"}>
                  {r.status.replace(/_/g, " ")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{r.subject}</p>
              {r.booking_reference && <p className="text-xs text-muted-foreground">Booking: {r.booking_reference}</p>}
              <p className="text-xs text-muted-foreground">Submitted {new Date(r.created_at).toLocaleDateString()}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
