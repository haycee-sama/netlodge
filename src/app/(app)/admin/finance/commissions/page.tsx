"use client";
import * as React from "react";
import { Loader2, AlertCircle, Percent } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface Commission {
  id: string; booking_id: string; referrer_user_id: string;
  commission_amount_kobo: number; status: string; created_at: string;
  bookings: { reference: string; property_id: string } | null;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}
function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", paid: "default", pending: "outline", rejected: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}
function fmtDate(d: string): string { return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }); }

export default function AdminCommissionsPage() {
  const [commissions, setCommissions] = React.useState<Commission[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/finance/commissions", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Commission[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setCommissions(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const totalPending = commissions.filter(c => c.status === "pending").reduce((s, c) => s + c.commission_amount_kobo, 0);
  const totalApproved = commissions.filter(c => c.status === "approved" || c.status === "paid").reduce((s, c) => s + c.commission_amount_kobo, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Finance" title="Commissions" description="Referral commission records and status." />
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Total commissions</p><p className="mt-1 text-sm font-bold">{commissions.length}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Pending value</p><p className="mt-1 text-sm font-bold">{koboToNaira(totalPending)}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Approved value</p><p className="mt-1 text-sm font-bold">{koboToNaira(totalApproved)}</p></CardContent></Card>
        </div>
        {commissions.length === 0 ? <EmptyState icon={<Percent className="h-5 w-5" aria-hidden />} title="No commissions" description="Commission records will appear here when referral bookings are confirmed." /> :
         <div className="space-y-3">
           {commissions.map(c => (
             <Card key={c.id}>
               <CardContent className="flex items-center justify-between gap-3 p-4">
                 <div className="min-w-0 flex-1 space-y-1">
                   <div className="flex items-center gap-2">
                     <span className="text-sm font-medium">{koboToNaira(c.commission_amount_kobo)}</span>
                     {statusBadge(c.status)}
                   </div>
                   <p className="text-xs text-muted-foreground">{c.bookings?.reference ?? "Unknown booking"}</p>
                   <p className="text-xs text-muted-foreground">{fmtDate(c.created_at)}</p>
                 </div>
               </CardContent>
             </Card>
           ))}
         </div>}
       </>}
    </div>
  );
}
