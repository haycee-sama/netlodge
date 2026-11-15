"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Wallet, Banknote, Info, ArrowRight, Building2, Hash } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { formatRelativeTime, formatNgn } from "@/lib/utils/format";

interface RefundTicket {
  id: string;
  reference: string;
  subject: string;
  description: string;
  status: string;
  priority: string;
  booking_id: string | null;
  booking_reference: string | null;
  booking_status: string | null;
  created_at: string;
  resolved_at: string | null;
  closed_at: string | null;
}

/** Parsed bank details extracted from a refund ticket description. */
interface ParsedBankDetails {
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
}

/**
 * Parse structured bank details out of a refund ticket's free-text
 * description. Nigerian bank accounts use a 10-digit NUBAN. We also look
 * for an account name (after "name:" or "acct name:") and a bank name
 * (after "bank:"). Returns nulls when nothing can be extracted — the UI
 * then falls back to showing the raw description.
 */
function parseBankDetails(description: string | null | undefined): ParsedBankDetails {
  const text = description ?? "";
  if (!text) return { accountNumber: null, accountName: null, bankName: null };

  // 10-digit NUBAN, optionally preceded by a label like "Account no:" or "NUBAN:".
  const nubanMatch = text.match(/\b(?:account\s*(?:no|number)?\s*[:\-]?\s*)?(\d{10})\b/i);
  const accountNumber = nubanMatch ? nubanMatch[1] : null;

  // Account name: "Account name: Jane Doe" or "Name: Jane Doe" or "Acct name: Jane Doe"
  const nameMatch = text.match(/(?:account\s*name|acct\s*name|name)\s*[:\-]\s*([a-zA-Z][\w\s.'-]{1,60})/i);
  const accountName = nameMatch ? nameMatch[1].trim() : null;

  // Bank name: "Bank: GTBank" or "Bank name: Access Bank" — capture up to the
  // next label or end of line.
  const bankMatch = text.match(/(?:bank\s*name|bank)\s*[:\-]\s*([a-zA-Z][\w\s.&'-]{1,40})/i);
  const bankName = bankMatch ? bankMatch[1].trim() : null;

  return { accountNumber, accountName, bankName };
}

/** Whether a refund description contains ANY bank-account hint at all. */
function hasBankHint(description: string | null | undefined): boolean {
  const p = parseBankDetails(description);
  return p.accountNumber !== null || p.bankName !== null || /bank|account|nuban/i.test(description ?? "");
}

export default function StudentBankDetailsPage() {
  const [refunds, setRefunds] = React.useState<RefundTicket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/student/refunds", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: RefundTicket[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setRefunds(json?.data ?? []);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  // Surface ALL refunds that contain a bank-account hint, newest first
  // (the API already returns newest-first). Previously the page only showed
  // the single most recent match, hiding the full refund-bank history.
  const refundsWithBank = refunds.filter(r => hasBankHint(r.description));
  const refundsPending = refunds.filter(r => !["resolved", "closed"].includes(r.status));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Finance" title="Bank details" description="Where refunds owed to you are sent." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      )}

      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-6">
          <Info className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          <div className="space-y-1">
            <p className="text-sm font-medium">How bank details work for students</p>
            <p className="text-sm text-muted-foreground">
              NetLodge does not store a standing bank account on your profile. When you request a refund, you provide the destination bank account details inside the refund request. The finance team verifies the account before initiating the transfer. This keeps your banking information scoped to each refund and reviewed individually.
            </p>
          </div>
        </CardContent>
      </Card>

      {refundsPending.length > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex items-start gap-3 p-5">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <div className="space-y-1">
              <p className="text-sm font-medium">{refundsPending.length} refund request{refundsPending.length === 1 ? "" : "s"} in progress</p>
              <p className="text-xs text-muted-foreground">
                Bank details for in-progress refunds are being reviewed by the finance team. You&apos;ll be notified when the refund is processed.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {refundsWithBank.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Wallet className="h-4 w-4" aria-hidden />
              Refund bank details ({refundsWithBank.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {refundsWithBank.map((r) => {
              const parsed = parseBankDetails(r.description);
              return (
                <div key={r.id} className="rounded-lg border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">{r.reference}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.booking_reference ? `Booking ${r.booking_reference}` : "No linked booking"} · {formatRelativeTime(r.created_at)}
                      </p>
                    </div>
                    <Badge variant={r.status === "resolved" || r.status === "closed" ? "default" : "secondary"} className="capitalize">
                      {r.status.replace(/_/g, " ")}
                    </Badge>
                  </div>

                  {(parsed.accountNumber || parsed.bankName || parsed.accountName) ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      {parsed.accountNumber && (
                        <div className="flex items-center gap-2 rounded-md bg-muted/40 p-2">
                          <Hash className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase text-muted-foreground">Account no.</p>
                            <p className="font-mono text-xs font-medium">{parsed.accountNumber}</p>
                          </div>
                        </div>
                      )}
                      {parsed.bankName && (
                        <div className="flex items-center gap-2 rounded-md bg-muted/40 p-2">
                          <Building2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase text-muted-foreground">Bank</p>
                            <p className="truncate text-xs font-medium">{parsed.bankName}</p>
                          </div>
                        </div>
                      )}
                      {parsed.accountName && (
                        <div className="flex items-center gap-2 rounded-md bg-muted/40 p-2">
                          <Wallet className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase text-muted-foreground">Account name</p>
                            <p className="truncate text-xs font-medium">{parsed.accountName}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">
                      Bank details mentioned in the refund description but could not be parsed. See the full refund ticket for details.
                    </p>
                  )}

                  <Button asChild variant="outline" size="sm">
                    <Link href="/student/refunds"><Banknote className="mr-2 h-4 w-4" aria-hidden /> View refund</Link>
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Wallet className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No bank details on file</p>
            <p className="mt-1 text-xs text-muted-foreground max-w-sm">
              You have not requested a refund yet, or your refund requests do not yet include bank details. When you request a refund, include your 10-digit NUBAN account number, bank name, and account name in the description.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href="/student/refunds">Request a refund <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Link>
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-6 space-y-2">
          <p className="text-sm font-medium">Need to update a refund destination?</p>
          <p className="text-xs text-muted-foreground">
            Open the refund ticket and add a follow-up message with the correct bank details, or contact support. Bank details cannot be edited after a refund has been processed.
          </p>
          <Button asChild variant="link" size="sm" className="h-auto p-0">
            <Link href="/student/support">Contact support</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
