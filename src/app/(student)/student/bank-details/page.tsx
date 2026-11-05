"use client";

import * as React from "react";
import { Wallet, Plus, Loader2, CheckCircle2, AlertCircle, Banknote, ShieldCheck } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, StatCard, EmptyState } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRelativeTime } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { toast } from "sonner";

interface BankAccount {
  id: string;
  account_holder_name: string;
  account_number_masked: string;
  account_last_four: string;
  bank_code: string;
  bank_name: string;
  is_active: boolean;
  is_verified: boolean;
  verified_at: string | null;
  created_at: string;
}
interface Bank { name: string; code: string; longname: string; }

export default function StudentBankDetailsPage() {
  const { session } = useAuth();
  const [accounts, setAccounts] = React.useState<BankAccount[]>([]);
  const [banks, setBanks] = React.useState<Bank[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [addOpen, setAddOpen] = React.useState(false);
  const [verifyTarget, setVerifyTarget] = React.useState<BankAccount | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const isAuth = session?.authenticated === true;

  const fetchDetails = React.useCallback(async () => {
    if (!isAuth) { setLoading(false); return; }
    try {
      const res = await fetch("/api/bank-details", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load");
      setAccounts(data.bankAccounts ?? []);
      setBanks(data.banks ?? []);
    } catch (e) {
      setError(sanitizeError(e));
    } finally { setLoading(false); }
  }, [isAuth]);

  React.useEffect(() => { fetchDetails(); }, [fetchDetails]);

  const verified = accounts.filter((a) => a.is_verified).length;
  const active = accounts.find((a) => a.is_active);

  async function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const accountName = (fd.get("accountName") as string)?.trim();
    const accountNumber = (fd.get("accountNumber") as string)?.trim();
    const bankCode = (fd.get("bankCode") as string)?.trim();
    if (!accountName || !accountNumber || !bankCode) {
      toast.error("All fields are required"); return;
    }
    if (!/^\d{10}$/.test(accountNumber)) {
      toast.error("Account number must be exactly 10 digits"); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/bank-details", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ accountName, accountNumber, bankCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save");
      toast.success("Bank account added", {
        description: "Verify your account to enable referral payouts.",
      });
      setAddOpen(false);
      await fetchDetails();
    } catch (e) {
      toast.error("Could not save bank details", { description: sanitizeError(e) });
    } finally { setSubmitting(false); }
  }

  async function handleVerify(accountNumber: string) {
    if (!verifyTarget) return;
    if (!/^\d{10}$/.test(accountNumber)) {
      toast.error("Account number must be exactly 10 digits"); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/bank-details/verify", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ bankAccountId: verifyTarget.id, accountNumber }),
      });
      const data = await res.json();
      if (res.ok && data.verified) {
        toast.success("Bank account verified", { description: data.resolvedName });
        setVerifyTarget(null);
        await fetchDetails();
      } else if (res.status === 409) {
        toast.error("Name mismatch", {
          description: data.message || `Resolved "${data.resolvedName}" vs expected "${data.expectedName}"`,
        });
      } else {
        throw new Error(data.error || data.message || "Verification failed");
      }
    } catch (e) {
      toast.error("Verification failed", { description: sanitizeError(e) });
    } finally { setSubmitting(false); }
  }

  if (!isAuth) {
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader title="Bank details" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Sign in with a real account.
        </CardContent></Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Referrals"
        title="Bank details"
        description="Add your bank account to receive referral commission payouts. Only one account can be active at a time."
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> Add account
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total accounts" value={accounts.length} icon={<Wallet className="h-4 w-4" />} />
        <StatCard label="Verified" value={verified} icon={<CheckCircle2 className="h-4 w-4" />} />
        <StatCard label="Active" value={active ? `****${active.account_last_four}` : "None"} icon={<Banknote className="h-4 w-4" />} />
      </div>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-4 text-sm text-destructive">{error}</CardContent>
        </Card>
      )}

      {accounts.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-5 w-5" />}
          title="No bank accounts yet"
          description="Add your bank details to receive referral payouts when students you refer complete bookings."
          action={<Button onClick={() => setAddOpen(true)}><Plus className="mr-2 h-4 w-4" /> Add account</Button>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {accounts.map((a) => (
                <li key={a.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium truncate">{a.account_holder_name}</p>
                        {a.is_verified ? (
                          <Badge className="bg-green-100 text-green-800"><CheckCircle2 className="mr-1 h-3 w-3" /> Verified</Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-800"><AlertCircle className="mr-1 h-3 w-3" /> Unverified</Badge>
                        )}
                        {a.is_active && <Badge variant="outline">Active</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">{a.account_number_masked}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.bank_name || banks.find((b) => b.code === a.bank_code)?.name || a.bank_code}
                        {" · "}Added {formatRelativeTime(a.created_at)}
                      </p>
                    </div>
                    {!a.is_verified && (
                      <Button variant="outline" size="sm" onClick={() => setVerifyTarget(a)}>
                        <ShieldCheck className="mr-2 h-3.5 w-3.5" /> Verify
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Add account dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add bank account</DialogTitle></DialogHeader>
          <form onSubmit={handleAdd} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="accountName">Account holder name</Label>
              <Input id="accountName" name="accountName" required defaultValue={`${session?.firstName ?? ""} ${session?.lastName ?? ""}`.trim()} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="accountNumber">Account number (10 digits)</Label>
              <Input id="accountNumber" name="accountNumber" required pattern="\d{10}" maxLength={10} inputMode="numeric" placeholder="0123456789" />
            </div>
            <div className="space-y-1.5">
              <Label>Bank</Label>
              <Select name="bankCode" required>
                <SelectTrigger><SelectValue placeholder="Select bank" /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {banks.map((b) => <SelectItem key={b.code} value={b.code}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Verify dialog */}
      <VerifyDialog
        target={verifyTarget}
        submitting={submitting}
        onOpenChange={(open) => !open && setVerifyTarget(null)}
        onVerify={handleVerify}
      />
    </div>
  );
}

function VerifyDialog({ target, submitting, onOpenChange, onVerify }: {
  target: BankAccount | null;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onVerify: (accountNumber: string) => void;
}) {
  const [accountNumber, setAccountNumber] = React.useState("");
  React.useEffect(() => { setAccountNumber(""); }, [target]);
  if (!target) return null;
  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Verify bank account</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Enter the 10-digit account number for <strong>{target.account_holder_name}</strong> ({target.account_number_masked}).
            We will resolve the account name via Paystack and verify it matches your profile name.
          </p>
          <Input
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder="0123456789"
            inputMode="numeric"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={submitting || accountNumber.length !== 10} onClick={() => onVerify(accountNumber)}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Verify account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
