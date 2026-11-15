"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, CreditCard, Download, Home } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { formatNgn, formatDateTime } from "@/lib/utils/format";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { downloadPaymentReceiptPdf } from "@/lib/utils/receipt-pdf";
import type { PaymentWithBooking } from "@/lib/supabase/payment-service";

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    success: "default",
    successful: "default",
    confirmed: "default",
    pending: "secondary",
    processing: "secondary",
    initialized: "secondary",
    abandoned: "outline",
    failed: "destructive",
    reversed: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s}</Badge>;
}

export default function StudentPaymentsPage() {
  const { t } = useI18n();
  const { session } = useAuth();
  const [payments, setPayments] = React.useState<PaymentWithBooking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [receiptLoadingId, setReceiptLoadingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/student/payments", {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        const json = (await res.json().catch(() => null)) as { data?: PaymentWithBooking[]; error?: { message?: string } } | null;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setPayments(json?.data ?? []);
      } catch {
        setError(t("student.payments.couldNotLoad"));
      }
      setLoading(false);
    })();
  }, [t]);

  async function downloadReceipt(payment: PaymentWithBooking) {
    setReceiptLoadingId(payment.id);
    try {
      // Fetch the canonical receipt shape from the server so the PDF always
      // reflects the current DB state, not a possibly-stale in-memory row.
      // Falls back to the in-memory payment if the endpoint is unavailable.
      let receipt: PaymentWithBooking = payment;
      try {
        const res = await fetch(`/api/v1/student/payments/${payment.id}/receipt`, {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          const json = (await res.json().catch(() => null)) as { data?: PaymentWithBooking } | null;
          if (json?.data) receipt = json.data;
        }
      } catch {
        // Network failure — fall back to the in-memory payment.
      }

      await downloadPaymentReceiptPdf(receipt, {
        recipientLabel: "student",
        recipientName: session ? `${session.firstName} ${session.lastName}`.trim() : undefined,
        recipientEmail: session?.email,
      });
    } catch {
      toast.error("Could not generate receipt");
    }
    setReceiptLoadingId(null);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  const successfulCount = payments.filter((p) => p.status === "success" || p.status === "successful").length;
  const totalPaidKobo = payments
    .filter((p) => p.status === "success" || p.status === "successful")
    .reduce((sum, p) => sum + p.amount_kobo, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow={t("student.payments.title")}
        title={t("student.payments.title")}
        description={t("student.payments.description")}
      />

      {payments.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">
                {successfulCount === 1
                  ? t("student.payments.successfulPayments.singular", { n: successfulCount })
                  : t("student.payments.successfulPayments.plural", { n: successfulCount })}
              </p>
              <p className="mt-1 text-xl font-semibold">{successfulCount}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{t("student.payments.paidThisYear")}</p>
              <p className="mt-1 text-xl font-semibold">{formatNgn(totalPaidKobo)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Total transactions</p>
              <p className="mt-1 text-xl font-semibold">{payments.length}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {error ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4" aria-hidden /> {error}
          </CardContent>
        </Card>
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="h-5 w-5" aria-hidden />}
          title={t("student.payments.noPayments.title")}
          description={t("student.payments.noPayments.desc")}
        />
      ) : (
        <div className="space-y-3">
          {payments.map((p) => {
            const isSuccessful = p.status === "success" || p.status === "successful";
            return (
              <Card key={p.id}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium font-mono">{p.reference}</span>
                        {statusBadge(p.status)}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatNgn(p.amount_kobo)} · {formatDateTime(p.initiated_at)}
                      </p>
                      {p.bookings && (
                        <div className="mt-2 space-y-1 rounded-md border border-border bg-muted/20 p-2 text-xs">
                          <div className="flex items-center gap-1">
                            <Home className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="font-medium">{p.bookings.properties?.name ?? "—"}</span>
                          </div>
                          {p.bookings.rentable_units?.identifier && (
                            <p className="pl-4 text-muted-foreground">
                              Room: <span className="font-medium text-foreground">{p.bookings.rentable_units.identifier}</span>
                            </p>
                          )}
                          <p className="pl-4 text-muted-foreground">
                            Booking:{" "}
                            <Link href={`/student/bookings/${p.bookings.id}`} className="font-medium text-foreground hover:underline">
                              {p.bookings.reference}
                            </Link>
                          </p>
                        </div>
                      )}
                      {p.gateway_reference && p.gateway_reference !== p.reference && (
                        <p className="text-xs text-muted-foreground">Paystack ref: {p.gateway_reference}</p>
                      )}
                      {!isSuccessful && p.failure_reason && (
                        <p className="text-xs text-destructive">{p.failure_reason}</p>
                      )}
                    </div>
                    {isSuccessful && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadReceipt(p)}
                        disabled={receiptLoadingId === p.id}
                      >
                        {receiptLoadingId === p.id ? (
                          <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
                        ) : (
                          <Download className="mr-1 h-4 w-4" aria-hidden />
                        )}
                        {t("student.payments.downloadReceipt")}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
