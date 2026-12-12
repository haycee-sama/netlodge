"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Wallet, TrendingUp, Banknote, AlertTriangle, Scale, Search, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AdminPageHeader as PageHeader, AdminPageLoading } from "@/components/admin/admin-page-components";

interface Overview {
  accounts: { account_code: string; total_debit_kobo: number; total_credit_kobo: number; balance_kobo: number }[];
  metrics: {
    gross_booking_value_kobo: number;
    cash_received_kobo: number;
    service_fee_revenue_kobo: number;
    finding_fee_revenue_kobo: number;
    landlord_payable_kobo: number;
    legal_fee_payable_kobo: number;
    caution_fee_liability_kobo: number;
    referrer_payable_kobo: number;
    refund_liability_kobo: number;
    outstanding_payouts_count: number;
    reconciliation_exceptions_count: number;
  };
}

function koboToNaira(k: number) {
  if (k === 0) return "NGN 0";
  return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" });
}

const ACCOUNT_NAMES: Record<string, string> = {
  "1000": "Payment Clearing", "2000": "Service Fee Revenue", "2100": "Finding Fee Revenue",
  "3000": "Landlord Payable", "3100": "Legal Fee Payable", "3200": "Caution Fee Liability",
  "4000": "Referrer Payable", "5000": "Payout Clearing", "6000": "Refund Liability", "9000": "Adjustment Account",
};

export default function FinanceDashboardPage() {
  const [data, setData] = React.useState<Overview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [lastUpdated, setLastUpdated] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await fetch("/api/v1/admin/finance/overview", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: Overview; error?: { message?: string } } | null;
        if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? "Finance overview is unavailable (HTTP " + res.status + ").");
        if (active) { setData(json.data); setLastUpdated(new Date().toISOString()); }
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

  React.useEffect(() => {
    const interval = window.setInterval(() => setReloadKey(value => value + 1), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  if (loading && !data) return <AdminPageLoading title="Financial control room" description="Loading reconciled balances, payment exceptions and payout obligations." />;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Finance" title="Finance dashboard" description="Platform financial overview — revenue, liabilities, and balances." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />{loading ? "Refreshing" : "Refresh"}</Button>} />
      <p className="text-xs text-muted-foreground">{loading ? "Refreshing financial snapshot…" : "Automatically refreshed every 60 seconds"}{lastUpdated ? ` · Last successful update ${new Date(lastUpdated).toLocaleTimeString("en-NG")}` : ""}</p>

      {error && !data ? (
        <Card><CardContent className="flex flex-col items-start justify-between gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>Try again</Button></CardContent></Card>
      ) : data ? (
        <>
          {error ? <Card><CardContent className="p-3 text-sm text-amber-700 dark:text-amber-300">Could not refresh the latest figures. Showing the last successful financial snapshot: {error}</CardContent></Card> : null}
        <>
          {/* Key metrics */}
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
            <MetricCard icon={<Wallet className="h-4 w-4" aria-hidden />} label="Gross booking value" value={koboToNaira(data.metrics.gross_booking_value_kobo)} />
            <MetricCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Cash received" value={koboToNaira(data.metrics.cash_received_kobo)} />
            <MetricCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Service fee revenue" value={koboToNaira(data.metrics.service_fee_revenue_kobo)} />
            <MetricCard icon={<TrendingUp className="h-4 w-4" aria-hidden />} label="Finding fee revenue" value={koboToNaira(data.metrics.finding_fee_revenue_kobo)} />
          </div>

          {/* Liabilities */}
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
            <MetricCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Landlord payable" value={koboToNaira(data.metrics.landlord_payable_kobo)} />
            <MetricCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Caution fee liability" value={koboToNaira(data.metrics.caution_fee_liability_kobo)} />
            <MetricCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Referrer payable" value={koboToNaira(data.metrics.referrer_payable_kobo)} />
            <MetricCard icon={<Banknote className="h-4 w-4" aria-hidden />} label="Refund liability" value={koboToNaira(data.metrics.refund_liability_kobo)} />
          </div>

          {/* Alerts */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Card><CardContent className="p-4 flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden />
              <div><p className="text-2xl font-bold">{data.metrics.reconciliation_exceptions_count}</p><p className="text-xs text-muted-foreground">Reconciliation exceptions</p></div>
              <Button asChild variant="ghost" size="sm" className="ml-auto"><Link href="/admin/finance/payment-exceptions">Investigate</Link></Button>
            </CardContent></Card>
            <Card><CardContent className="p-4 flex items-center gap-3">
              <Banknote className="h-5 w-5 text-muted-foreground" aria-hidden />
              <div><p className="text-2xl font-bold">{data.metrics.outstanding_payouts_count}</p><p className="text-xs text-muted-foreground">Pending payout requests</p></div>
              <Button asChild variant="ghost" size="sm" className="ml-auto"><Link href="/admin/finance/payouts">Review</Link></Button>
            </CardContent></Card>
          </div>

          {/* Quick links */}
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
            <QuickLink href="/admin/finance/transactions" icon={<Search className="h-4 w-4" aria-hidden />} label="Transactions" />
            <QuickLink href="/admin/finance/payouts" icon={<Banknote className="h-4 w-4" aria-hidden />} label="Payout review" />
            <QuickLink href="/admin/finance/refunds" icon={<Wallet className="h-4 w-4" aria-hidden />} label="Refund review" />
            <QuickLink href="/admin/finance/reconciliation" icon={<Scale className="h-4 w-4" aria-hidden />} label="Reconciliation" />
            <QuickLink href="/admin/finance/payment-exceptions" icon={<AlertTriangle className="h-4 w-4" aria-hidden />} label="Payment exceptions" />
            <QuickLink href="/admin/finance/ledger" icon={<Wallet className="h-4 w-4" aria-hidden />} label="Ledger" />
          </div>

          {/* Account balances */}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Account balances</h2>
            <div className="space-y-2">
              {data.accounts.map(a => (
                <Card key={a.account_code} className="rounded-xl border-border/70 shadow-sm">
                  <CardContent className="flex items-center justify-between p-3">
                    <div>
                      <p className="text-sm font-medium">{a.account_code} — {ACCOUNT_NAMES[a.account_code] ?? "Unknown"}</p>
                      <p className="text-xs text-muted-foreground">Debit: {koboToNaira(a.total_debit_kobo)} · Credit: {koboToNaira(a.total_credit_kobo)}</p>
                    </div>
                    <p className="text-sm font-bold">{koboToNaira(a.balance_kobo)}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}

function MetricCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="h-full overflow-hidden rounded-2xl border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"><CardContent className="space-y-3 p-5">
      <div className="flex items-center gap-2 text-muted-foreground">{icon}<span className="text-xs">{label}</span></div>
      <p className="font-display text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{value}</p>
    </CardContent></Card>
  );
}

function QuickLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return <Link href={href}><Card className="h-full rounded-2xl border-border/70 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"><CardContent className="flex items-center gap-2 p-3 text-sm font-medium">{icon} {label}</CardContent></Card></Link>;
}
