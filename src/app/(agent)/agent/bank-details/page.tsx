"use client";

import * as React from "react";
import {
  Wallet,
  Plus,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Banknote,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader, StatCard, EmptyState } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";

interface BankAccount {
  id: string;
  account_holder_name: string;
  account_number_masked: string;
  account_last_four: string | null;
  bank_code: string;
  bank_name: string | null;
  is_active: boolean;
  is_verified: boolean;
  verified_at: string | null;
  created_at: string;
}

interface Bank {
  name: string;
  code: string;
  longname: string;
}

interface BankDetailsResponse {
  bankAccounts: BankAccount[];
  banks: Bank[];
  error?: string;
}

interface AddAccountResponse {
  success: true;
  bankAccount: BankAccount;
  recipientCode: string;
  verified: boolean;
  message?: string;
  error?: string;
}

interface VerifySuccessResponse {
  success: true;
  verified: true;
  resolvedName: string;
  matchedName: string;
}

interface VerifyMismatchResponse {
  success: false;
  verified: false;
  resolvedName: string;
  expectedName: string;
  message: string;
}

interface VerifyErrorResponse {
  success: false;
  verified: false;
  error: string;
}

const ACCOUNT_NUMBER_PATTERN = /^\d{10}$/;

function maskDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 10);
}

function lastFour(account: BankAccount): string {
  if (account.account_last_four && account.account_last_four.length > 0) {
    return account.account_last_four;
  }
  if (account.account_number_masked && account.account_number_masked.length >= 4) {
    return account.account_number_masked.slice(-4);
  }
  return "—";
}

function bankLabel(account: BankAccount, banks: Bank[]): string {
  if (account.bank_name && account.bank_name.trim().length > 0) {
    return account.bank_name;
  }
  const match = banks.find((b) => b.code === account.bank_code);
  if (match?.name) return match.name;
  return account.bank_code || "Unknown bank";
}

export default function AgentBankDetailsPage() {
  const { session } = useAuth();
  const [bankAccounts, setBankAccounts] = React.useState<BankAccount[]>([]);
  const [banks, setBanks] = React.useState<Bank[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Add account dialog state
  const [addOpen, setAddOpen] = React.useState(false);
  const [addName, setAddName] = React.useState("");
  const [addNumber, setAddNumber] = React.useState("");
  const [addBankCode, setAddBankCode] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  // Verify dialog state
  const [verifyAccount, setVerifyAccount] = React.useState<BankAccount | null>(null);
  const [verifyNumber, setVerifyNumber] = React.useState("");
  const [verifying, setVerifying] = React.useState(false);
  const [verifyMismatch, setVerifyMismatch] = React.useState<VerifyMismatchResponse | null>(null);

  const fetchBankDetails = React.useCallback(async () => {
    if (!session?.userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agent/bank-details");
      const data = (await res.json()) as BankDetailsResponse;
      if (!res.ok || data.error) {
        throw new Error(data.error ?? "Failed to load bank details");
      }
      setBankAccounts(data.bankAccounts ?? []);
      setBanks(data.banks ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load bank details");
    } finally {
      setLoading(false);
    }
  }, [session?.userId]);

  React.useEffect(() => {
    fetchBankDetails();
  }, [fetchBankDetails]);

  function openAddDialog() {
    setAddName(session ? `${session.firstName} ${session.lastName}`.trim() : "");
    setAddNumber("");
    setAddBankCode("");
    setAddOpen(true);
  }

  async function submitAdd() {
    const name = addName.trim();
    const number = maskDigits(addNumber);
    if (!name) {
      toast.error("Account name is required");
      return;
    }
    if (!ACCOUNT_NUMBER_PATTERN.test(number)) {
      toast.error("Account number must be exactly 10 digits");
      return;
    }
    if (!addBankCode) {
      toast.error("Please select a bank");
      return;
    }
    setAdding(true);
    try {
      const res = await fetch("/api/agent/bank-details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountName: name, accountNumber: number, bankCode: addBankCode }),
      });
      const data = (await res.json()) as AddAccountResponse;
      if (!res.ok || data.error || !data.success) {
        throw new Error(data.error ?? "Could not save bank details");
      }
      toast.success("Bank account added", {
        description: data.message ?? "Verify your account to enable commission payouts.",
      });
      setAddOpen(false);
      await fetchBankDetails();
    } catch (e) {
      toast.error("Could not save bank details", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setAdding(false);
    }
  }

  function openVerifyDialog(account: BankAccount) {
    setVerifyAccount(account);
    setVerifyNumber("");
    setVerifyMismatch(null);
  }

  function closeVerifyDialog() {
    setVerifyAccount(null);
    setVerifyNumber("");
    setVerifyMismatch(null);
  }

  async function submitVerify() {
    if (!verifyAccount) return;
    const number = maskDigits(verifyNumber);
    if (!ACCOUNT_NUMBER_PATTERN.test(number)) {
      toast.error("Account number must be exactly 10 digits");
      return;
    }
    setVerifying(true);
    setVerifyMismatch(null);
    try {
      const res = await fetch("/api/agent/bank-details/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankAccountId: verifyAccount.id, accountNumber: number }),
      });
      const data = (await res.json()) as
        | VerifySuccessResponse
        | VerifyMismatchResponse
        | VerifyErrorResponse;
      if (res.ok && data.success && data.verified) {
        toast.success("Bank account verified", {
          description: `Resolved name matched your profile.`,
        });
        closeVerifyDialog();
        await fetchBankDetails();
        return;
      }
      if (res.status === 409 && !data.success && "expectedName" in data) {
        setVerifyMismatch(data as VerifyMismatchResponse);
        return;
      }
      const message =
        ("error" in data && data.error) ||
        ("message" in data && data.message) ||
        "Verification failed";
      throw new Error(message);
    } catch (e) {
      toast.error("Verification failed", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setVerifying(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          eyebrow="Bank details"
          title="Bank accounts"
          description="Manage the bank accounts used to receive your commission payouts."
        />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          eyebrow="Bank details"
          title="Bank accounts"
          description="Manage the bank accounts used to receive your commission payouts."
        />
        <EmptyState
          icon={<AlertCircle className="h-5 w-5" aria-hidden />}
          title="Could not load bank details"
          description={error}
          action={
            <Button variant="outline" onClick={() => fetchBankDetails()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const totalAccounts = bankAccounts.length;
  const verifiedAccounts = bankAccounts.filter((a) => a.is_verified).length;
  const activeAccount = bankAccounts.find((a) => a.is_active) ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow="Bank details"
        title="Bank accounts"
        description="Manage the bank accounts used to receive your commission payouts."
        actions={
          <Button onClick={openAddDialog}>
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            Add bank account
          </Button>
        }
      />

      {/* Stat cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Total accounts"
          value={totalAccounts}
          icon={<Banknote className="h-4 w-4" aria-hidden />}
        />
        <StatCard
          label="Verified"
          value={verifiedAccounts}
          icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
          hint={verifiedAccounts === 0 ? "No verified accounts" : undefined}
        />
        <StatCard
          label="Active account"
          value={activeAccount ? `****${lastFour(activeAccount)}` : "None"}
          icon={<Wallet className="h-4 w-4" aria-hidden />}
          hint={activeAccount ? bankLabel(activeAccount, banks) : "No active account"}
        />
      </div>

      {/* Info banner */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-4">
          <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          <div className="flex-1">
            <p className="font-medium text-primary">How bank accounts work</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Bank accounts are used for commission payouts. Only one account can
              be active at a time. Adding a new account deactivates the previous
              one. Verify each account so payouts are not delayed.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Saved accounts */}
      <section>
        <h2 className="mb-3 font-display text-lg font-semibold">Saved accounts</h2>
        {bankAccounts.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-5 w-5" aria-hidden />}
            title="No bank accounts yet"
            description="Add your bank details to receive commission payouts."
            action={
              <Button onClick={openAddDialog}>
                <Plus className="mr-2 h-4 w-4" aria-hidden />
                Add bank account
              </Button>
            }
          />
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {bankAccounts.map((account) => {
                  const label = bankLabel(account, banks);
                  return (
                    <li
                      key={account.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium">
                            {account.account_holder_name}
                          </p>
                          {account.is_active && (
                            <Badge className="bg-primary/10 text-primary">Active</Badge>
                          )}
                          {account.is_verified ? (
                            <Badge className="bg-success/10 text-success">
                              <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden />
                              Verified
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-warning-foreground">
                              <AlertCircle className="mr-1 h-3 w-3" aria-hidden />
                              Unverified
                            </Badge>
                          )}
                        </div>
                        <p className="font-mono text-xs text-muted-foreground">
                          {account.account_number_masked}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {label} · Added {formatRelativeTime(account.created_at)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {!account.is_verified && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openVerifyDialog(account)}
                          >
                            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                            Verify
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        )}
      </section>

      {/* Add bank account dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add bank account</DialogTitle>
            <DialogDescription>
              Enter your bank details. A Paystack transfer recipient is created
              so commission payouts can be sent to this account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="add-account-name">Account name</Label>
              <Input
                id="add-account-name"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder="Name on the bank account"
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-account-number">Account number</Label>
              <Input
                id="add-account-number"
                value={addNumber}
                onChange={(e) => setAddNumber(maskDigits(e.target.value))}
                placeholder="10-digit account number"
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-bank">Bank</Label>
              <Select value={addBankCode} onValueChange={setAddBankCode}>
                <SelectTrigger id="add-bank" className="w-full">
                  <SelectValue placeholder="Select a bank" />
                </SelectTrigger>
                <SelectContent className="max-h-72 overflow-y-auto">
                  {banks.map((b) => (
                    <SelectItem key={b.code} value={b.code}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={adding}>
              Cancel
            </Button>
            <Button onClick={submitAdd} disabled={adding}>
              {adding ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Saving…
                </>
              ) : (
                <>
                  <Plus className="mr-2 h-4 w-4" aria-hidden />
                  Add account
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Verify bank account dialog */}
      <Dialog
        open={verifyAccount !== null}
        onOpenChange={(open) => {
          if (!open) closeVerifyDialog();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify bank account</DialogTitle>
            <DialogDescription>
              {verifyAccount
                ? `Enter the full 10-digit account number for ${verifyAccount.account_holder_name} at ${bankLabel(
                    verifyAccount,
                    banks,
                  )}. We resolve the name via Paystack and match it against your profile.`
                : "Enter the full 10-digit account number. We resolve the name via Paystack and match it against your profile."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="verify-account-number">Account number</Label>
              <Input
                id="verify-account-number"
                value={verifyNumber}
                onChange={(e) => setVerifyNumber(maskDigits(e.target.value))}
                placeholder="10-digit account number"
                inputMode="numeric"
                autoComplete="off"
                maxLength={10}
                disabled={verifying}
              />
            </div>
            {verifyMismatch && (
              <div className="rounded-md border border-warning/30 bg-warning/5 p-3 space-y-1.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-foreground" aria-hidden />
                  <p className="text-sm font-medium text-warning-foreground">
                    Name mismatch
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">{verifyMismatch.message}</p>
                <div className="mt-1 grid gap-1 text-xs sm:grid-cols-2">
                  <div className="rounded-md bg-background/60 p-2">
                    <p className="text-muted-foreground">Resolved name</p>
                    <p className="font-medium">{verifyMismatch.resolvedName}</p>
                  </div>
                  <div className="rounded-md bg-background/60 p-2">
                    <p className="text-muted-foreground">Expected (your profile)</p>
                    <p className="font-medium">{verifyMismatch.expectedName}</p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Update your profile name to match the account holder, or add an
                  account that belongs to you.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeVerifyDialog} disabled={verifying}>
              Close
            </Button>
            <Button onClick={submitVerify} disabled={verifying}>
              {verifying ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Verifying…
                </>
              ) : (
                <>
                  <ShieldCheck className="mr-2 h-4 w-4" aria-hidden />
                  Verify account
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
