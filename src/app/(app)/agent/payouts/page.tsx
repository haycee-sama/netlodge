"use client";
import * as React from "react";
import { Loader2, AlertCircle, Banknote, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Payout { id: string; amount_kobo: number; status: string; created_at: string; bank_account_ref: string | null; notes: string | null; reviewed_at: string | null; }
interface BankAccount { id: string; account_name: string; account_number_masked: string; bank_name: string; is_verified: boolean; }
interface Overview { gross_allocated_kobo: number; pending_payout_kobo: number; approved_payout_kobo: number; paid_kobo: number; available_kobo: number; }

function koboToNaira(k: number): string { return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100); }
function statusBadge(s: string) { const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = { approved: "default", executed: "default", pending: "outline", rejected: "destructive", cancelled: "destructive" }; return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>; }

export default function AgentPayoutsPage() {
  const [payouts, setPayouts] = React.useState<Payout[]>([]);
  const [overview, setOverview] = React.useState<Overview | null>(null);
  const [bankAccounts, setBankAccounts] = React.useState<BankAccount[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({ amountNaira: "", bankAccountRef: "", notes: "" });

  async function load() {
    setLoading(true); setError(null);
    try {
      const [pRes, oRes, bRes] = await Promise.all([
        fetch("/api/v1/referrer/finance/payouts", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch("/api/v1/referrer/finance/overview", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
        fetch("/api/v1/referrer/bank-accounts", { credentials: "include", headers: { Accept: "application/json" }, cache: "no-store" }),
      ]);
      const pJson = (await pRes.json().catch(() => null)) as { data?: Payout[]; error?: { message?: string } } | null;
      const oJson = (await oRes.json().catch(() => null)) as { data?: Overview } | null;
      const bJson = (await bRes.json().catch(() => null)) as { data?: BankAccount[]; error?: { message?: string } } | null;
      if (!pRes.ok) setError(pJson?.error?.message ?? `HTTP ${pRes.status}`);
      else if (!oRes.ok || !bRes.ok || !Array.isArray(bJson?.data)) setError(bJson?.error?.message ?? "Could not load payout account details.");
      else { setPayouts(pJson?.data ?? []); setOverview(oJson?.data ?? null); setBankAccounts(bJson.data.filter(account => account.is_verified)); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, []);

  async function requestPayout() {
    const naira = Number(form.amountNaira);
    if (!naira || naira <= 0) { toast.error("Enter a valid amount"); return; }
    if (!form.bankAccountRef) { toast.error("Choose a verified payout bank account", { description: "Add an account in Payout bank accounts first." }); return; }
    const kobo = Math.round(naira * 100);
    if (overview && kobo > overview.available_kobo) { toast.error("Amount exceeds available balance", { description: `Available: ${koboToNaira(overview.available_kobo)}` }); return; }
    setCreating(true);
    try {
      const res = await fetch("/api/v1/referrer/finance/payouts", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount_kobo: kobo, bank_account_ref: form.bankAccountRef, notes: form.notes.trim() || undefined }) });
      if (res.ok) { toast.success("Payout requested"); setCreateOpen(false); setForm({ amountNaira: "", bankAccountRef: "", notes: "" }); load(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Request failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Payouts" title="Commission payouts" description="Your earnings and payout history."
        actions={<Button size="sm" onClick={() => setCreateOpen(true)} disabled={!overview || overview.available_kobo <= 0}><Plus className="mr-2 h-4 w-4" aria-hidden /> Request payout</Button>} />
      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Gross allocated</p><p className="mt-1 text-sm font-bold">{koboToNaira(overview.gross_allocated_kobo)}</p></CardContent></Card>
          <Card className="border-primary/40 bg-primary/5"><CardContent className="p-3"><p className="text-xs text-muted-foreground">Available</p><p className="mt-1 text-sm font-bold text-primary">{koboToNaira(overview.available_kobo)}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Pending</p><p className="mt-1 text-sm font-bold">{koboToNaira(overview.pending_payout_kobo)}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Approved</p><p className="mt-1 text-sm font-bold">{koboToNaira(overview.approved_payout_kobo)}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Paid</p><p className="mt-1 text-sm font-bold">{koboToNaira(overview.paid_kobo)}</p></CardContent></Card>
        </div>
      )}
      {error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       payouts.length === 0 ? <EmptyState icon={<Banknote className="h-5 w-5" aria-hidden />} title="No payouts yet" description="Request a payout when you have an available balance." /> :
       <div className="space-y-3">{payouts.map(p => (<Card key={p.id}><CardContent className="flex items-center justify-between gap-3 p-4"><div className="space-y-0.5"><p className="text-sm font-medium">{koboToNaira(p.amount_kobo)}</p><p className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleDateString()}</p>{p.notes && <p className="text-xs text-muted-foreground italic">"{p.notes}"</p>}</div><div className="flex items-center gap-2">{p.reviewed_at && <span className="text-xs text-muted-foreground">Reviewed {new Date(p.reviewed_at).toLocaleDateString()}</span>}{statusBadge(p.status)}</div></CardContent></Card>))}</div>}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader><DialogTitle>Request a payout</DialogTitle><DialogDescription>Enter the amount you want to withdraw from your commission balance.</DialogDescription></DialogHeader>
          <div className="space-y-4 py-2">
            {overview && <div className="rounded-lg border bg-muted/30 p-3 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Available balance</span><span className="font-medium">{koboToNaira(overview.available_kobo)}</span></div></div>}
            <div className="space-y-1.5"><Label htmlFor="amount">Amount (in Naira)</Label><Input id="amount" type="number" min={0} step={100} value={form.amountNaira} onChange={e => setForm(f => ({ ...f, amountNaira: e.target.value }))} placeholder="e.g. 50000" disabled={creating} /></div>
            <div className="space-y-1.5"><Label htmlFor="bank-ref">Verified payout bank account</Label><select id="bank-ref" value={form.bankAccountRef} onChange={e => setForm(f => ({ ...f, bankAccountRef: e.target.value }))} disabled={creating || bankAccounts.length === 0} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose a verified account</option>{bankAccounts.map(account => <option key={account.id} value={account.id}>{account.bank_name} · {account.account_name} · {account.account_number_masked}</option>)}</select>{bankAccounts.length === 0 && <p className="text-xs text-muted-foreground">No verified account saved. <a className="underline underline-offset-4" href="/agent/bank-details">Add a payout bank account</a>.</p>}</div>
            <div className="space-y-1.5"><Label htmlFor="notes">Notes (optional)</Label><Textarea id="notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} disabled={creating} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button><Button onClick={requestPayout} disabled={creating || !form.bankAccountRef}>{creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Banknote className="mr-2 h-4 w-4" aria-hidden />} Submit request</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
