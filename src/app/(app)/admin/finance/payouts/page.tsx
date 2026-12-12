"use client";
import * as React from "react";
import { Loader2, AlertCircle, Banknote, CheckCircle2, XCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Payout {
  id: string; amount_kobo: number; status: string; party_type: string;
  bank_account_ref: string | null; notes: string | null; created_at: string;
  reviewed_at: string | null; reviewed_by: string | null;
  request_user_id: string; rejection_reason: string | null;
  bank_account?: { account_name: string; account_number_masked: string; bank_name: string } | null;
  transfer_status?: string;
  transfer_error?: string | null;
  transfer_code?: string | null;
  can_review?: boolean;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}
function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", executed: "default", pending: "outline", rejected: "destructive", cancelled: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}
function fmtDate(d: string): string { return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" }); }

export default function AdminPayoutsPage() {
  const [payouts, setPayouts] = React.useState<Payout[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState("pending");
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const load = React.useCallback(async (status: string) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status !== "all") params.set("status", status);
      const query = params.size ? `?${params.toString()}` : "";
      const res = await fetch(`/api/v1/admin/finance/payouts${query}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { data?: Payout[]; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load payout requests (HTTP ${res.status}).`);
      if (!Array.isArray(json?.data)) throw new Error("Payout service returned an incomplete response.");
      setPayouts(json.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load payout requests. Try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(statusFilter); }, [load, statusFilter, reloadKey]);

  async function approve(id: string) {
    if (actionLoading) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/payouts/${id}/approve`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { data?: { payout_id?: string; status?: string }; error?: { message?: string } } | null;
      if (!res.ok || json?.data?.payout_id !== id || json.data.status !== "approved") {
        toast.error("Approve failed", { description: json?.error?.message ?? "Approval could not be confirmed. Refresh before retrying." });
        return;
      }
      toast.success("Payout approved");
      await load(statusFilter);
    } catch {
      toast.error("Approval outcome is unknown", { description: "Refresh payout requests before attempting this action again." });
      setReloadKey(value => value + 1);
    } finally {
      setActionLoading(null);
    }
  }

  async function execute(id: string) {
    if (actionLoading) return;
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/payouts/${id}/execute`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { payout_id?: string; payout_status?: string; transfer_status?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || json?.data?.payout_id !== id) {
        toast.error("Transfer could not be confirmed", {
          description: json?.error?.message ?? "Refresh payout status before taking another action.",
        });
        setReloadKey(value => value + 1);
        return;
      }
      if (json.data.payout_status === "executed") {
        toast.success("Payout executed and reconciled");
      } else {
        toast.info("Transfer submitted", { description: `Paystack status: ${json.data.transfer_status ?? "pending"}.` });
      }
      await load(statusFilter);
    } catch {
      toast.error("Transfer outcome is unknown", { description: "Refresh the payout record. Do not start another transfer while its status is uncertain." });
      setReloadKey(value => value + 1);
    } finally {
      setActionLoading(null);
    }
  }

  async function finalize(id: string) {
    if (actionLoading) return;
    const otp = window.prompt("Enter the Paystack transfer OTP sent to the merchant account.");
    if (otp === null) return;
    if (!/^\\d{4,8}$/.test(otp.trim())) {
      toast.error("Enter the OTP exactly as sent by Paystack.");
      return;
    }
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/payouts/${id}/finalize`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ otp: otp.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { payout_id?: string; payout_status?: string; transfer_status?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || json?.data?.payout_id !== id) {
        toast.error("Transfer finalization failed", { description: json?.error?.message ?? "Refresh the payout before trying again." });
        setReloadKey(value => value + 1);
        return;
      }
      toast.success(json.data.payout_status === "executed" ? "Payout executed and reconciled" : "OTP accepted; transfer is processing");
      await load(statusFilter);
    } catch {
      toast.error("Finalization outcome is unknown", { description: "Refresh the payout. Do not initiate another transfer." });
      setReloadKey(value => value + 1);
    } finally {
      setActionLoading(null);
    }
  }

  async function reject(id: string) {
    if (actionLoading) return;
    const reason = window.prompt("Why is this payout being rejected? This reason will be recorded.");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A rejection reason is required.");
      return;
    }
    setActionLoading(id);
    try {
      const res = await fetch(`/api/v1/admin/finance/payouts/${id}/reject`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { payout_id?: string; status?: string }; error?: { message?: string } } | null;
      if (!res.ok || json?.data?.payout_id !== id || json.data.status !== "rejected") {
        toast.error("Rejection failed", { description: json?.error?.message ?? "Rejection could not be confirmed. Refresh before retrying." });
        return;
      }
      toast.success("Payout rejected");
      await load(statusFilter);
    } catch {
      toast.error("Rejection outcome is unknown", { description: "Refresh payout requests before attempting this action again." });
      setReloadKey(value => value + 1);
    } finally {
      setActionLoading(null);
    }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Finance" title="Payout requests" description="Review and approve landlord/agent payout requests." />
      <div className="flex items-center gap-2">
        <Select value={statusFilter} onValueChange={v => setStatusFilter(v)}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="approved">Approved</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
            <SelectItem value="executed">Executed</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Refresh</Button>
        <span className="ml-auto text-xs text-muted-foreground">{payouts.length} payouts</span>
      </div>
      {error ? <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card> :
       payouts.length === 0 ? <EmptyState icon={<Banknote className="h-5 w-5" aria-hidden />} title="No payouts" description="No payout requests match this filter." /> :
       <div className="space-y-3">
         {payouts.map(p => (
           <Card key={p.id}>
             <CardContent className="flex items-center justify-between gap-3 p-4">
               <div className="min-w-0 flex-1 space-y-1">
                 <div className="flex items-center gap-2">
                   <span className="text-sm font-medium">{koboToNaira(p.amount_kobo)}</span>
                   <Badge variant="outline">{p.party_type}</Badge>
                   {statusBadge(p.status)}
                 </div>
                 {p.bank_account && <p className="text-xs text-muted-foreground truncate">Bank: {p.bank_account.bank_name} · {p.bank_account.account_name} · {p.bank_account.account_number_masked}</p>}
                 {p.transfer_status && p.transfer_status !== "not_started" && <p className="text-xs text-muted-foreground">Transfer: {p.transfer_status}</p>}
                 {p.transfer_error && <p className="text-xs text-amber-700 dark:text-amber-400">{p.transfer_error}</p>}
                 {p.notes && <p className="text-xs text-muted-foreground italic">{p.notes}</p>}
                 <p className="text-xs text-muted-foreground">{fmtDate(p.created_at)}</p>
               </div>
               {p.can_review && (p.status === "pending" || p.status === "approved") && (
                 <div className="flex gap-2">
                   <Button size="sm" onClick={() => approve(p.id)} disabled={actionLoading === p.id}>
                     {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
                     Approve
                   </Button>
                   {p.status === "pending" && <Button size="sm" variant="destructive" onClick={() => reject(p.id)} disabled={actionLoading === p.id}>
                     {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <XCircle className="h-4 w-4" aria-hidden />}
                     Reject
                   </Button>}
                   {p.status === "approved" && p.transfer_error?.includes("OTP required") ? (
                     <Button size="sm" onClick={() => finalize(p.id)} disabled={actionLoading === p.id}>
                       {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
                       Finalize OTP
                     </Button>
                   ) : p.status === "approved" && <Button size="sm" onClick={() => execute(p.id)} disabled={actionLoading === p.id}>
                     {actionLoading === p.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Banknote className="h-4 w-4" aria-hidden />}
                     Execute transfer
                   </Button>}
                 </div>
               )}
             </CardContent>
           </Card>
         ))}
       </div>}
    </div>
  );
}
