"use client";

import * as React from "react";
import { Wallet, Loader2, TrendingUp, Clock, CheckCircle2, Banknote, Building, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { PayoutStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn, formatDateTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface Payout {
  id: string;
  reference: string;
  gross_kobo: number;
  platform_fee_kobo: number;
  net_kobo: number;
  status: string;
  settled_at: string | null;
  scheduled_for: string;
  bank_account_masked: string;
  created_at: string;
}

export default function LandlordPayoutsPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [payouts, setPayouts] = React.useState<Payout[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  // Bank details state
  const [banks, setBanks] = React.useState<{ name: string; code: string; longname: string }[]>([]);
  const [bankAccounts, setBankAccounts] = React.useState<any[]>([]);
  const [accountName, setAccountName] = React.useState("");
  const [accountNumber, setAccountNumber] = React.useState("");
  const [bankCode, setBankCode] = React.useState("");
  const [savingBank, setSavingBank] = React.useState(false);
  const [bankMsg, setBankMsg] = React.useState<string | null>(null);

  // Fetch payouts + bank details on mount
  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    supabase
      .from("payouts")
      .select("*")
      .eq("landlord_id", session!.userId)
      .order("scheduled_for", { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(sanitizeError(error));
        else setPayouts((data as Payout[]) ?? []);
        setLoading(false);
      });
  }, [isSupabaseAuth, session]);

  // Fetch bank details (banks list + existing accounts)
  React.useEffect(() => {
    if (!isSupabaseAuth) return;
    fetch("/api/landlord/bank-details", { credentials: "include" })
      .then(r => r.json())
      .then(data => {
        if (data.banks) setBanks(data.banks);
        if (data.bankAccounts) setBankAccounts(data.bankAccounts);
      })
      .catch(() => {});
  }, [isSupabaseAuth]);

  async function handleVerifyBank(bankAccountId: string) {
    const acctNum = window.prompt("Enter your 10-digit account number to verify:");
    if (!acctNum || !/^\d{10}$/.test(acctNum.trim())) {
      if (acctNum !== null) setBankMsg("Account number must be exactly 10 digits");
      return;
    }
    setSavingBank(true);
    setBankMsg(null);
    try {
      const res = await fetch("/api/landlord/bank-details/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ bankAccountId, accountNumber: acctNum.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBankMsg(data.error || "Verification failed");
      } else {
        setBankMsg("✅ Bank account verified — ready for payouts.");
        setBankAccounts(prev => prev.map(a => a.id === bankAccountId ? { ...a, is_verified: true, paystack_resolved_name: data.resolvedName } : a));
      }
    } catch {
      setBankMsg("Network error — please try again");
    } finally {
      setSavingBank(false);
    }
  }

  async function handleSaveBank() {
    if (!accountName.trim() || !accountNumber.trim() || !bankCode) {
      setBankMsg("All fields are required");
      return;
    }
    if (!/^\d{10}$/.test(accountNumber.trim())) {
      setBankMsg("Account number must be exactly 10 digits");
      return;
    }
    setSavingBank(true);
    setBankMsg(null);
    try {
      const res = await fetch("/api/landlord/bank-details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          accountName: accountName.trim(),
          accountNumber: accountNumber.trim(),
          bankCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBankMsg(data.error || "Failed to save bank details");
      } else {
        setBankMsg("✅ Bank details saved! Paystack transfer recipient created.");
        setAccountName(""); setAccountNumber(""); setBankCode("");
        // Refresh bank accounts — add the new one, deactivate old ones
        setBankAccounts(prev => {
          const deactivated = prev.map(a => ({ ...a, is_active: false }));
          return [data.bankAccount, ...deactivated];
        });
      }
    } catch {
      setBankMsg("Network error — please try again");
    } finally {
      setSavingBank(false);
    }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader eyebrow={t("landlord.payouts.eyebrow")} title={t("landlord.payouts.title")} />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          {t("landlord.payouts.signInPrompt")}
        </CardContent></Card>
      </div>
    );
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const totalSettled = payouts.filter((p) => p.status === "settled").reduce((s, p) => s + p.net_kobo, 0);
  const totalPending = payouts.filter((p) => ["scheduled", "in_flight"].includes(p.status)).reduce((s, p) => s + p.net_kobo, 0);
  const totalGross = payouts.reduce((s, p) => s + p.gross_kobo, 0);
  const totalFees = payouts.reduce((s, p) => s + p.platform_fee_kobo, 0);
  const settledCount = payouts.filter((p) => p.status === "settled").length;
  const inProgressCount = payouts.filter((p) => ["scheduled", "in_flight"].includes(p.status)).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader eyebrow={t("landlord.payouts.eyebrow")} title={t("landlord.payouts.title")} description={t("landlord.payouts.description")} />

      {/* Bank Details Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building className="h-4 w-4" /> Bank Account Details
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Existing bank accounts */}
          {bankAccounts.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Saved accounts</p>
              {bankAccounts.map((a) => (
                <div key={a.id} className={`flex items-center justify-between rounded-lg border p-3 text-sm ${a.is_active ? "border-success/30 bg-success/5" : "border-border bg-muted/30"}`}>
                  <div>
                    <p className="font-medium">{a.account_holder_name || a.account_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.account_number_masked || `****${(a.account_last_four || "")}`} · {banks.find(b => b.code === a.bank_code)?.name || a.bank_name || a.bank_code}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {a.is_verified ? (
                      <Badge variant="outline" className="text-success"><CheckCircle2 className="mr-1 h-3 w-3" /> Verified</Badge>
                    ) : a.is_active ? (
                      <Button size="sm" variant="outline" disabled={savingBank} onClick={() => handleVerifyBank(a.id)}>
                        {savingBank ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                        Verify
                      </Button>
                    ) : null}
                    {a.is_active && !a.is_verified && <Badge variant="outline" className="text-warning">Unverified</Badge>}
                    {a.is_active && a.is_verified && <Badge variant="outline" className="text-success">Active</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Bank details form */}
          <div className="space-y-3">
            <p className="text-sm font-medium">Add bank account</p>
            <p className="text-xs text-muted-foreground">
              Enter your bank details to receive payouts. A Paystack transfer recipient will be created automatically.
              {process.env.NODE_ENV !== "production" && " (Test mode — no real bank account is linked.)"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="accountName" className="text-xs">Account name</Label>
                <Input id="accountName" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="e.g. John Doe" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="accountNumber" className="text-xs">Account number (10 digits)</Label>
                <Input id="accountNumber" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="e.g. 0123456789" inputMode="numeric" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Bank</Label>
              <Select value={bankCode} onValueChange={setBankCode}>
                <SelectTrigger><SelectValue placeholder="Select your bank" /></SelectTrigger>
                <SelectContent className="max-h-60">
                  {banks.map((b) => (
                    <SelectItem key={b.code} value={b.code} className="py-2">
                      <span className="font-medium">{b.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground line-clamp-1">{b.longname}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {bankMsg && (
              <p className={`text-sm ${bankMsg.startsWith("✅") ? "text-success" : "text-destructive"}`}>{bankMsg}</p>
            )}
            <Button onClick={handleSaveBank} disabled={savingBank || !accountName.trim() || !accountNumber.trim() || !bankCode}>
              {savingBank ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…</> : <><Save className="mr-2 h-4 w-4" /> Save bank details</>}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Stats grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="space-y-1 p-5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
              <p className="text-xs text-muted-foreground">{t("landlord.payouts.settled")}</p>
            </div>
            <p className="font-display text-2xl font-bold text-success">{formatNgn(totalSettled)}</p>
            <p className="text-xs text-muted-foreground">{settledCount === 1 ? t("landlord.payouts.settledCount.singular", { n: settledCount }) : t("landlord.payouts.settledCount.plural", { n: settledCount })}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-5">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-warning" aria-hidden />
              <p className="text-xs text-muted-foreground">{t("landlord.payouts.pending")}</p>
            </div>
            <p className="font-display text-2xl font-bold">{formatNgn(totalPending)}</p>
            <p className="text-xs text-muted-foreground">{t("landlord.payouts.inProgress", { n: inProgressCount })}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-5">
            <div className="flex items-center gap-2">
              <Banknote className="h-4 w-4 text-primary" aria-hidden />
              <p className="text-xs text-muted-foreground">{t("landlord.payouts.grossVolume")}</p>
            </div>
            <p className="font-display text-2xl font-bold">{formatNgn(totalGross)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1 p-5">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-destructive" aria-hidden />
              <p className="text-xs text-muted-foreground">{t("landlord.payouts.platformFees")}</p>
            </div>
            <p className="font-display text-2xl font-bold text-destructive">{formatNgn(totalFees)}</p>
          </CardContent>
        </Card>
      </div>
      {error ? (
        <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      ) : payouts.length === 0 ? (
        <EmptyState icon={<Wallet className="h-5 w-5" aria-hidden />} title={t("landlord.payouts.noPayouts.title")} description={t("landlord.payouts.noPayouts.desc")} />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {payouts.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{p.reference}</p>
                      <PayoutStatusBadge status={p.status as any} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("landlord.payouts.bank", { mask: p.bank_account_masked })} · {t("landlord.payouts.scheduled", { date: formatDateTime(p.scheduled_for) })}
                      {p.settled_at && ` · ${t("landlord.payouts.settledAt", { date: formatDateTime(p.settled_at) })}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium">{formatNgn(p.net_kobo)}</p>
                    <p className="text-xs text-muted-foreground">{t("landlord.payouts.gross", { amount: formatNgn(p.gross_kobo) })} · {t("landlord.payouts.fee", { amount: formatNgn(p.platform_fee_kobo) })}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
