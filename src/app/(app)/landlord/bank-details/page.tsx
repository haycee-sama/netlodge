"use client";

import * as React from "react";
import { AlertCircle, Banknote, CheckCircle2, Loader2, Plus, ShieldCheck, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

type BankAccount = {
  id: string;
  account_name: string;
  account_number_masked: string;
  bank_name: string;
  bank_code: string;
  is_verified: boolean;
  is_default: boolean;
  created_at: string;
};
type Bank = { name: string; code: string };

export default function LandlordBankDetailsPage() {
  const [accounts, setAccounts] = React.useState<BankAccount[]>([]);
  const [banks, setBanks] = React.useState<Bank[]>([]);
  const [accountNumber, setAccountNumber] = React.useState("");
  const [bankCode, setBankCode] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accountResponse, bankResponse] = await Promise.all([
        fetch("/api/v1/landlord/bank-accounts", { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } }),
        fetch("/api/v1/landlord/bank-accounts?directory=true", { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } }),
      ]);
      const [accountJson, bankJson] = await Promise.all([
        accountResponse.json().catch(() => null),
        bankResponse.json().catch(() => null),
      ]) as [{ data?: BankAccount[]; error?: { message?: string } } | null, { data?: Bank[]; error?: { message?: string } } | null];
      if (!accountResponse.ok || !Array.isArray(accountJson?.data)) {
        throw new Error(accountJson?.error?.message ?? "Could not load saved bank accounts.");
      }
      if (!bankResponse.ok || !Array.isArray(bankJson?.data)) {
        throw new Error(bankJson?.error?.message ?? "Could not load the bank directory.");
      }
      setAccounts(accountJson.data);
      setBanks(bankJson.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load payout bank details.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  async function saveAccount() {
    if (saving) return;
    if (!/^\d{10}$/.test(accountNumber)) {
      toast.error("Enter a valid 10-digit account number");
      return;
    }
    if (!bankCode) {
      toast.error("Choose your bank");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/v1/landlord/bank-accounts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ account_number: accountNumber, bank_code: bankCode }),
      });
      const json = await response.json().catch(() => null) as { data?: BankAccount; error?: { message?: string } } | null;
      if (!response.ok || !json?.data?.id || !json.data.is_verified) {
        toast.error("Bank account could not be verified", { description: json?.error?.message ?? "Check the details and try again." });
        return;
      }
      toast.success("Bank account verified and saved");
      setAccountNumber("");
      setBankCode("");
      await load();
    } catch {
      toast.error("Could not reach NetLodge", { description: "Check your connection and try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Finance"
        title="Payout bank accounts"
        description="Add a bank account in your own name. NetLodge verifies the account before it can receive a payout."
        actions={<Button asChild variant="outline" size="sm"><a href="/landlord/payouts"><Banknote className="mr-2 h-4 w-4" aria-hidden /> Payouts</a></Button>}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Plus className="h-4 w-4" aria-hidden /> Add a bank account</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payout-bank">Bank</Label>
              <select id="payout-bank" value={bankCode} onChange={event => setBankCode(event.target.value)} disabled={loading || saving}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="">Select your bank</option>
                {banks.map(bank => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payout-account-number">Account number</Label>
              <Input id="payout-account-number" inputMode="numeric" autoComplete="off" maxLength={10}
                value={accountNumber} onChange={event => setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="10-digit account number" disabled={saving} />
            </div>
          </div>
          <div className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <p>The account name must match your NetLodge profile. Paystack verifies the account and registers it as a payout recipient. Your full account number is never shown in this list.</p>
          </div>
          <Button onClick={saveAccount} disabled={saving || loading || !bankCode || accountNumber.length !== 10}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden />}
            Verify and save account
          </Button>
        </CardContent>
      </Card>

      {error && <Card><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{error}<Button variant="ghost" size="sm" onClick={() => void load()}>Retry</Button></CardContent></Card>}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Saved payout accounts</h2>
          <Badge variant="secondary">{accounts.length} saved</Badge>
        </div>
        {loading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
        ) : accounts.length === 0 ? (
          <Card><CardContent className="flex flex-col items-center py-10 text-center">
            <Wallet className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No payout account saved</p>
            <p className="mt-1 text-sm text-muted-foreground">Verify an account above before requesting a payout.</p>
          </CardContent></Card>
        ) : accounts.map(account => (
          <Card key={account.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="space-y-1">
                <p className="font-medium">{account.account_name}</p>
                <p className="text-sm text-muted-foreground">{account.bank_name} · {account.account_number_masked}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={account.is_verified ? "default" : "outline"}>{account.is_verified ? "Verified" : "Unverified"}</Badge>
                {account.is_default && <Badge variant="secondary">Default</Badge>}
              </div>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
