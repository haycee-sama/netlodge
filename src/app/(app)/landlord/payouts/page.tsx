"use client";
import * as React from "react";
import { AlertCircle, Banknote, Plus, TrendingUp, Wallet, Clock, CheckCircle2, RefreshCw } from "lucide-react";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Payout {
  id: string; amount_kobo: number; status: string; created_at: string;
  party_type: string; bank_account_ref: string | null; notes: string | null;
  reviewed_at: string | null; reviewed_by: string | null;
}

interface BankAccount {
  id: string;
  account_name: string;
  account_number_masked: string;
  bank_name: string;
  is_verified: boolean;
}

interface Overview {
  gross_allocated_kobo: number;
  pending_payout_kobo: number;
  approved_payout_kobo: number;
  paid_kobo: number;
  available_kobo: number;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    approved: "default", executed: "default", pending: "outline",
    rejected: "destructive", cancelled: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}

export default function LandlordPayoutsPage() {
  const [payouts, setPayouts] = React.useState<Payout[]>([]);
  const [overview, setOverview] = React.useState<Overview | null>(null);
  const [bankAccounts, setBankAccounts] = React.useState<BankAccount[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({ amountNaira: "", bankAccountRef: "", notes: "" });
  const [reloadKey, setReloadKey] = React.useState(0);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [payoutsRes, overviewRes, bankAccountsRes] = await Promise.all([
        fetch("/api/v1/landlord/finance/payouts", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
        }),
        fetch("/api/v1/landlord/finance/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
        }),
        fetch("/api/v1/landlord/bank-accounts", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
        }),
      ]);
      const payoutsJson = (await payoutsRes.json().catch(() => null)) as {
        data?: Payout[] | null;
        error?: { message?: string };
      } | null;
      const overviewJson = (await overviewRes.json().catch(() => null)) as {
        data?: Overview;
        error?: { message?: string };
      } | null;
      const bankAccountsJson = (await bankAccountsRes.json().catch(() => null)) as {
        data?: BankAccount[];
        error?: { message?: string };
      } | null;

      if (!payoutsRes.ok) throw new Error(payoutsJson?.error?.message ?? `Could not load payout history (HTTP ${payoutsRes.status}).`);
      if (!overviewRes.ok) throw new Error(overviewJson?.error?.message ?? `Could not load payout balance (HTTP ${overviewRes.status}).`);
      if (!bankAccountsRes.ok) throw new Error(bankAccountsJson?.error?.message ?? `Could not load bank accounts (HTTP ${bankAccountsRes.status}).`);
      if ((payoutsJson?.data != null && !Array.isArray(payoutsJson.data)) || !overviewJson?.data || !Array.isArray(bankAccountsJson?.data)) {
        throw new Error("The payout service returned incomplete information. Please retry.");
      }
      setPayouts(Array.isArray(payoutsJson?.data) ? payoutsJson.data : []);
      setOverview(overviewJson.data);
      setBankAccounts(bankAccountsJson.data.filter(account => account.is_verified));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load payout information. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);


  React.useEffect(() => { void load(); }, [load, reloadKey]);

  async function requestPayout() {
    if (creating) return;
    const naira = Number(form.amountNaira);
    if (!Number.isFinite(naira) || naira <= 0 || !/^\\d+(?:\\.\\d{1,2})?$/.test(form.amountNaira.trim())) {
      toast.error("Enter a valid amount", { description: "Use a positive amount with no more than two decimal places." });
      return;
    }
    const kobo = Math.round(naira * 100);
    if (!Number.isSafeInteger(kobo) || kobo <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (!form.bankAccountRef) {
      toast.error("Choose a verified payout bank account", { description: "Add and verify an account in Payout bank accounts first." });
      return;
    }
    if (!overview || kobo > overview.available_kobo) {
      toast.error("Amount exceeds available balance", {
        description: overview ? `Available: ${koboToNaira(overview.available_kobo)}` : "Refresh your balance and try again.",
      });
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/v1/landlord/finance/payouts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          amount_kobo: kobo,
          bank_account_ref: form.bankAccountRef,
          notes: form.notes.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { payout_id?: string; status?: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.payout_id) {
        toast.error("Payout request failed", {
          description: json?.error?.message ?? `HTTP ${res.status}. No request was confirmed.`,
        });
        return;
      }
      toast.success("Payout requested", { description: "Your request is pending review by the finance team." });
      setCreateOpen(false);
      setForm({ amountNaira: "", bankAccountRef: "", notes: "" });
      await load();
    } catch {
      toast.error("Could not reach NetLodge", { description: "We could not confirm the request. Refresh payout history before submitting again." });
    } finally {
      setCreating(false);
    }
  }

  if (loading && !overview) return <div className="flex items-center justify-center py-12"><LoadingIndicator size="sm" /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Payouts"
        description="Your earnings, payout requests, and history."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Refresh
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)} disabled={!overview || overview.available_kobo <= 0}>
              <Plus className="mr-2 h-4 w-4" aria-hidden /> Request payout
            </Button>
          </div>
        }
      />

      {error && overview ? <Card className="border-destructive/20"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role="alert"><span>{`Showing the last successfully loaded payout information. ${error}`}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Retry</Button></CardContent></Card> : loading && overview ? <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><LoadingIndicator size="xs" /> Refreshing payout information…</div> : null}

      {/* Overview cards */}
      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Gross allocated" value={koboToNaira(overview.gross_allocated_kobo)} />
          <StatCard icon={<Wallet className="h-4 w-4" aria-hidden />} label="Available" value={koboToNaira(overview.available_kobo)} highlight />
          <StatCard icon={<Clock className="h-4 w-4" aria-hidden />} label="Pending" value={koboToNaira(overview.pending_payout_kobo)} />
          <StatCard icon={<CheckCircle2 className="h-4 w-4" aria-hidden />} label="Approved" value={koboToNaira(overview.approved_payout_kobo)} />
          <StatCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Paid" value={koboToNaira(overview.paid_kobo)} />
        </div>
      )}

      {error && !overview ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : payouts.length === 0 ? (
        <EmptyState icon={<Banknote className="h-5 w-5" aria-hidden />} title="No payouts yet" description="Request a payout when you have an available balance." />
      ) : (
        <div className="space-y-3">
          {payouts.map(p => (
            <Card key={p.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{koboToNaira(p.amount_kobo)}</p>
                  <p className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleDateString()}</p>
                  {p.notes && <p className="text-xs text-muted-foreground italic">"{p.notes}"</p>}
                </div>
                <div className="flex items-center gap-2">
                  {p.reviewed_at && <span className="text-xs text-muted-foreground">Reviewed {new Date(p.reviewed_at).toLocaleDateString()}</span>}
                  {statusBadge(p.status)}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Request Payout Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Request a payout</DialogTitle>
            <DialogDescription>
              Enter the amount you want to withdraw. Your request will be reviewed by the finance team before the transfer is initiated.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {overview && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Available balance</span>
                  <span className="font-medium">{koboToNaira(overview.available_kobo)}</span>
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="amount">Amount (in Naira)</Label>
              <Input id="amount" type="number" min={0} step={100} value={form.amountNaira} onChange={e => setForm(f => ({ ...f, amountNaira: e.target.value }))} placeholder="e.g. 50000" disabled={creating} />
              {form.amountNaira && Number(form.amountNaira) > 0 && (
                <p className="text-xs text-muted-foreground">= {koboToNaira(Math.round(Number(form.amountNaira) * 100))}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bank-ref">Verified payout bank account</Label>
              <select id="bank-ref" value={form.bankAccountRef} onChange={e => setForm(f => ({ ...f, bankAccountRef: e.target.value }))} disabled={creating || bankAccounts.length === 0}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="">Choose a verified account</option>
                {bankAccounts.map(account => (
                  <option key={account.id} value={account.id}>{account.bank_name} · {account.account_name} · {account.account_number_masked}</option>
                ))}
              </select>
              {bankAccounts.length === 0 && (
                <p className="text-xs text-muted-foreground">No verified account saved. <a className="underline underline-offset-4" href="/landlord/bank-details">Add a payout bank account</a>.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes (optional)</Label>
              <Textarea id="notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Any note for the finance team" disabled={creating} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={requestPayout} disabled={creating || !form.bankAccountRef}>
              {creating ? <LoadingIndicator size="sm" className="mr-2" /> : <Banknote className="mr-2 h-4 w-4" aria-hidden />}
              Submit request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatCard({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value: string; highlight?: boolean }) {
  return (
    <Card className={highlight ? "border-primary/40 bg-primary/5" : ""}>
      <CardContent className="p-3">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          {icon}
          <span className="text-xs">{label}</span>
        </div>
        <p className={`mt-1 text-sm font-bold ${highlight ? "text-primary" : ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
