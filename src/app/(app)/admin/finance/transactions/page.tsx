"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Search } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface PaymentRow { id: string; reference: string; booking_id: string; amount_kobo: number; status: string; reconciliation_status: string; created_at: string; bookings?: { id: string; reference: string; status: string } | null }

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }

export default function TransactionExplorerPage() {
  const [search, setSearch] = React.useState("");
  const [payments, setPayments] = React.useState<PaymentRow[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      const res = await fetch(`/api/v1/admin/finance/transactions?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PaymentRow[] | { payments?: PaymentRow[] }; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else {
        const d = json?.data;
        setPayments(Array.isArray(d) ? d : (d as { payments?: PaymentRow[] })?.payments ?? []);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }, [search]);

  React.useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Finance" title="Transaction explorer" description="Search transactions by reference, booking, or payment ID." />
      <div className="flex items-center gap-2">
        <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
        <Input placeholder="Search by reference (e.g. NL-2026-...)" value={search} onChange={e => setSearch(e.target.value)} className="max-w-sm" />
        <Button size="sm" onClick={load} disabled={loading}>Search</Button>
      </div>
      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div> :
       error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       payments.length === 0 ? <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No transactions found.</CardContent></Card> :
       <div className="space-y-3">
         {payments.map(p => (
           <Card key={p.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{p.reference}</span>
                   <Badge variant={p.status === "success" ? "default" : p.status === "failed" ? "destructive" : "secondary"}>{p.status}</Badge>
                   {p.reconciliation_status !== "ok" ? <Badge variant="destructive">{p.reconciliation_status}</Badge> : null}
                 </div>
                 <p className="text-xs text-muted-foreground">{p.bookings?.reference ?? "—"} · {koboToNaira(p.amount_kobo)} · {new Date(p.created_at).toLocaleString()}</p>
               </div>
               <Button asChild size="sm" variant="ghost"><Link href={`/admin/finance/transactions/${p.id}`}>Open</Link></Button>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
