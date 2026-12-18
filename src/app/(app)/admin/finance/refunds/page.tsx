"use client";
import * as React from "react";
import { Loader2, AlertCircle, RotateCcw, CheckCircle2, XCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Refund {
  id: string; booking_id: string; amount_kobo: number; status: string;
  reason: string; created_at: string; processed_at: string | null;
  support_ticket_id: string | null; payment_attempt_id: string | null;
  provider_status: string | null; provider_refund_id: string | null;
  provider_refund_reference: string | null; provider_updated_at: string | null;
  bookings: { reference: string; property_id: string } | null;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}
function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", processed: "default", pending: "outline", rejected: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}
function fmtDate(d: string): string { return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }); }

export default function AdminRefundsPage() {
  const [refunds, setRefunds] = React.useState<Refund[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("pending");
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);
  const [decisionReasons, setDecisionReasons] = React.useState<Record<string, string>>({});
  const [destinations, setDestinations] = React.useState<Record<string, { account_name: string; bank_name: string; bank_code: string; account_number: string } | null>>({});
  const [destinationLoading, setDestinationLoading] = React.useState<string | null>(null);

  async function load(status: string) {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds?status=${status}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Refund[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setRefunds(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(statusFilter); }, []);

  async function loadDestination(id: string) {
    setDestinationLoading(id);
    try {
      const response = await fetch("/api/v1/admin/finance/refunds/" + id + "/destination", { credentials: "include", headers: { Accept: "application/json" } });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not load bank details");
      setDestinations(current => ({ ...current, [id]: json?.data ?? null }));
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not load bank details"); }
    finally { setDestinationLoading(null); }
  }
  async function approve(id: string) {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds/${id}/approve`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: decisionReasons[id]?.trim() || "Approved after finance review" }) });
      if (res.ok) { toast.success("Refund approved"); load(statusFilter); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Approve failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  async function reject(id: string) {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds/${id}/reject`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: decisionReasons[id]?.trim() || "Rejected after finance review" }) });
      if (res.ok) { toast.success("Refund rejected"); load(statusFilter); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Reject failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setActionLoading(null);
  }

  async function processRefund(id: string) {
    if (!confirm("Submit this approved refund to Paystack TEST mode? This cannot be automatically undone.")) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds/${id}/process`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success("Refund submitted to Paystack", { description: `Provider status: ${json?.data?.provider_status ?? "pending"}` });
        await load(statusFilter);
      } else {
        toast.error("Refund submission not confirmed", { description: json?.error?.message ?? `HTTP ${res.status}` });
        await load(statusFilter);
      }
    } catch {
      toast.error("Network error. Do not submit again until the provider status is reconciled.");
      await load(statusFilter);
    }
    setActionLoading(null);
  }

  async function retryRefund(id: string) {
    if (!confirm("Retry this refund using the verified bank details supplied by the student?")) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds/${id}/retry`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success("Refund retry submitted", { description: `Provider status: ${json?.data?.provider_status ?? "processing"}` });
      } else {
        toast.error("Refund retry not confirmed", { description: json?.error?.message ?? `HTTP ${res.status}` });
      }
      await load(statusFilter);
    } catch {
      toast.error("Network error. Do not retry again until the provider status is reconciled.");
      await load(statusFilter);
    }
    setActionLoading(null);
  }

  async function reconcileRefund(id: string) {
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/refunds/${id}/reconcile`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success("Refund reconciled", { description: `Provider status: ${json?.data?.provider_status ?? "updated"}` });
      } else {
        toast.error("Refund not reconciled", { description: json?.error?.message ?? `HTTP ${res.status}` });
      }
      await load(statusFilter);
    } catch {
      toast.error("Could not reach the reconciliation service. Do not submit another refund.");
      await load(statusFilter);
    }
    setActionLoading(null);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Finance" title="Refund requests" description="Review and process student refund requests." />
      <div className="flex items-center gap-2">
        <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); load(v); }}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
            <SelectItem value="processed">Processed</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
        <span className="ml-auto text-xs text-muted-foreground">{refunds.length} refunds</span>
      </div>
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       refunds.length === 0 ? <EmptyState icon={<RotateCcw className="h-5 w-5" aria-hidden />} title="No refunds" description="No refund requests match this filter." /> :
       <div className="space-y-3">
         {refunds.map(r => (
           <Card key={r.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{koboToNaira(r.amount_kobo)}</span>
                   {statusBadge(r.status)}
                 </div>
                 <p className="text-xs text-muted-foreground">{r.bookings?.reference ?? "Unknown booking"}</p>
                 <p className="text-xs text-muted-foreground">{r.reason}</p>
                 <p className="text-xs text-muted-foreground">{fmtDate(r.created_at)}</p>
                 {r.provider_status && (
                   <p className="text-xs text-muted-foreground">
                     Paystack: <span className="font-medium">{r.provider_status}</span>
                     {r.provider_refund_id ? ` · Ref ${r.provider_refund_id}` : ""}
                   </p>
                 )}
                 {r.provider_status === "failed" && r.provider_refund_id && (
                   <p className="text-xs text-amber-600">Paystack reported a failed refund. Review the refund in the Paystack dashboard; NetLodge will not create another refund automatically.</p>
                 )}
                 {(r.provider_status === "submission_unknown" || r.provider_status === "submitting") && (
                   <div className="space-y-2">
                     <p className="text-xs text-amber-600">
                       {r.provider_status === "submitting"
                         ? "Refund submission is active. If it remains in this state for more than five minutes, reconcile it."
                         : "Provider outcome is unknown. Reconcile before attempting another submission."}
                     </p>
                     <Button size="sm" variant="outline" onClick={() => reconcileRefund(r.id)} disabled={actionLoading === r.id}>
                       {actionLoading === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                       Reconcile with Paystack
                     </Button>
                   </div>
                 )}
               </div>
               <div className="flex flex-col items-end gap-2">
                 {r.support_ticket_id && <Button size="sm" variant="outline" onClick={() => loadDestination(r.id)} disabled={destinationLoading === r.id}>
                   {destinationLoading === r.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                   {destinations[r.id] ? "Refresh bank details" : "View bank details"}
                 </Button>}
                 {destinations[r.id] && <div className="rounded-md border bg-muted/30 p-3 text-xs">
                   <p className="font-semibold">Verified refund destination</p>
                   <p>{destinations[r.id]?.account_name}</p>
                   <p>{destinations[r.id]?.bank_name} ({destinations[r.id]?.bank_code})</p>
                   <p className="font-mono">{destinations[r.id]?.account_number}</p>
                 </div>}
                 {r.status === "pending" && <>
                   <Input aria-label="Finance decision reason" placeholder="Decision reason" value={decisionReasons[r.id] ?? ""} onChange={event => setDecisionReasons(current => ({ ...current, [r.id]: event.target.value }))} className="w-48" />
                   <div className="flex gap-2">
                     <Button size="sm" onClick={() => approve(r.id)} disabled={actionLoading === r.id}>
                       {actionLoading === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}Approve
                     </Button>
                     <Button size="sm" variant="destructive" onClick={() => reject(r.id)} disabled={actionLoading === r.id || (decisionReasons[r.id] ?? "").trim().length < 10}>
                       {actionLoading === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <XCircle className="h-4 w-4" aria-hidden />}Reject
                     </Button>
                   </div>
                 </>}
                 {r.status === "approved" && (!r.provider_status || (r.provider_status === "failed" && !r.provider_refund_id)) && (
                   <Button size="sm" onClick={() => processRefund(r.id)} disabled={actionLoading === r.id}>
                     {actionLoading === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                     Submit to Paystack TEST
                   </Button>
                 )}
                 {r.status === "approved" && r.provider_status === "needs-attention" && (
                   <Button size="sm" onClick={() => retryRefund(r.id)} disabled={actionLoading === r.id}>
                     {actionLoading === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                     Retry with verified bank details
                   </Button>
                 )}
               </div>
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
