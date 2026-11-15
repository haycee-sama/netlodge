"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Wallet, Banknote, Info, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { formatRelativeTime } from "@/lib/utils/format";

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

/**
 * /student/bank-details
 *
 * Students do not maintain a standing bank account record (unlike landlords
 * and agents who receive payouts). Instead, the destination bank account
 * for a refund is captured inside each refund request (support ticket with
 * category='refund_enquiry'). This page mirrors the agent/landlord
 * "Bank details" affordance by surfacing those refund-bound bank details
 * and explaining the per-refund capture model.
 */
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

  // Best-effort: scan refund descriptions for a bank account hint. The
  // refund request form may capture the account in free-text — we surface
  // the most recent refund that mentions a 10-digit NUBAN-style number.
  const refundWithBank = refunds.find(r => /\b\d{10}\b/.test(r.description ?? "") || /bank|account|nuban/i.test(r.description ?? ""));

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

      {refundWithBank ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Wallet className="h-4 w-4" aria-hidden /> Most recent refund bank details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Refund reference</p>
              <p className="text-sm font-medium">{refundWithBank.reference}</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Booking</p>
              <p className="text-sm font-medium">{refundWithBank.booking_reference ?? "—"}</p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">Status</p>
              <Badge variant={refundWithBank.status === "resolved" || refundWithBank.status === "closed" ? "default" : "secondary"} className="mt-1">
                {refundWithBank.status.replace(/_/g, " ")}
              </Badge>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/student/refunds"><Banknote className="mr-2 h-4 w-4" aria-hidden /> View all refunds</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Wallet className="mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">No bank details on file</p>
            <p className="mt-1 text-xs text-muted-foreground max-w-sm">
              You have not requested a refund yet. When you do, the destination bank account you provide will be shown here.
            </p>
            <Button asChild variant="outline" size="sm" className="mt-4">
              <Link href="/student/refunds">View refunds <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Link>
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
