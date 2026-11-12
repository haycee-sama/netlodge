"use client";
import * as React from "react";
import { Loader2, AlertCircle, Wallet, Banknote, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-components";

interface Payout {
  id: string;
  amount_kobo: number;
  status: string;
  created_at: string;
  bank_account_ref: string | null;
  notes: string | null;
}

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

function fmtDate(d: string): string {
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

export default function LandlordBankDetailsPage() {
  const [payouts, setPayouts] = React.useState<Payout[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/finance/payouts", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Payout[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setPayouts(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  // Find the most recent bank_account_ref used
  const lastBankRef = payouts.find(p => p.bank_account_ref)?.bank_account_ref ?? null;
  const payoutsWithBankRef = payouts.filter(p => p.bank_account_ref);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Finance" title="Bank details" description="Your payout bank account information." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      )}

      {/* Info card */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-6">
          <Info className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          <div className="space-y-1">
            <p className="text-sm font-medium">How bank details work</p>
            <p className="text-sm text-muted-foreground">
              Bank account details are entered when you request a payout on the Payouts page. The reference you provide (e.g. bank name and account number) is stored with each payout request and reviewed by the finance team before the transfer is initiated.
            </p>
            <p className="text-sm text-muted-foreground">
              There is no separate bank account management page — each payout carries its own bank reference, so you can use different accounts for different payouts if needed.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Last used bank reference */}
      {lastBankRef ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Wallet className="h-4 w-4" aria-hidden /> Last used bank account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Bank account reference</p>
              <p className="text-sm font-medium">{lastBankRef}</p>
            </div>
            <Button asChild variant="outline" size="sm">
              <a href="/landlord/payouts"><Banknote className="mr-2 h-4 w-4" aria-hidden /> Request a new payout</a>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Wallet className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">No bank account on file yet.</p>
            <p className="text-xs text-muted-foreground mt-1">Your bank details will be saved when you request your first payout.</p>
            <Button asChild className="mt-4" size="sm">
              <a href="/landlord/payouts"><Banknote className="mr-2 h-4 w-4" aria-hidden /> Request a payout</a>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* History of payouts with bank refs */}
      {payoutsWithBankRef.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Bank reference history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {payoutsWithBankRef.map(p => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{p.bank_account_ref}</p>
                  <p className="text-xs text-muted-foreground">{koboToNaira(p.amount_kobo)} &middot; {fmtDate(p.created_at)}</p>
                </div>
                <Badge variant={p.status === "paid" ? "default" : p.status === "rejected" || p.status === "cancelled" ? "destructive" : "outline"}>{p.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
