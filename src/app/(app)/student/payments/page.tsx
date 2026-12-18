"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, CreditCard, Download, Home, RotateCcw, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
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
  const [retryingId, setRetryingId] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const res = await fetch("/api/v1/student/payments?page=1&per_page=50", {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: PaymentWithBooking[]; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load payment history (HTTP ${res.status}).`);
        if (!Array.isArray(json?.data)) throw new Error("Payment history returned an unexpected response. Please try again.");
        if (active) setPayments(json.data);
      } catch (cause) {
        if (!active) return;
        setError(timedOut
          ? "Loading payment history took too long. Please try again."
          : cause instanceof Error ? cause.message : t("student.payments.couldNotLoad"));
      } finally {
        window.clearTimeout(timeout);
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [t, reloadKey]);


  async function retryPayment(payment: PaymentWithBooking) {
    if (retryingId) return;
    const bookingId = payment.bookings?.id;
    if (!bookingId) {
      toast.error("This payment is not linked to a booking.");
      return;
    }
    if (payment.status !== "failed") {
      toast.error("This payment cannot be retried", { description: "Only a confirmed failed attempt can be retried. Check its latest status first." });
      return;
    }

    setRetryingId(payment.id);
    try {
      const retryResponse = await fetch(`/api/v1/student/payments/${payment.id}/retry`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const retryJson = await retryResponse.json().catch(() => null) as {
        data?: { retryable?: boolean; booking_id?: string };
        error?: { message?: string };
      } | null;
      if (!retryResponse.ok || !retryJson?.data?.retryable || retryJson.data.booking_id !== bookingId) {
        throw new Error(retryJson?.error?.message ?? `Payment is not eligible for retry (HTTP ${retryResponse.status}).`);
      }

      const initResponse = await fetch(`/api/v1/student/bookings/${bookingId}/payment`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const initJson = await initResponse.json().catch(() => null) as {
        data?: { authorization_url?: string };
        error?: { message?: string };
      } | null;
      const authorizationUrl = initJson?.data?.authorization_url;
      if (!initResponse.ok || !authorizationUrl) {
        throw new Error(initJson?.error?.message ?? "Checkout could not be confirmed. Refresh payment history before trying again.");
      }

      let checkoutUrl: URL;
      try {
        checkoutUrl = new URL(authorizationUrl);
      } catch {
        throw new Error("The payment provider returned an invalid checkout link.");
      }
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.paystack.com") {
        throw new Error("The payment provider returned an untrusted checkout link.");
      }
      window.location.assign(checkoutUrl.toString());
    } catch (cause) {
      toast.error("Payment retry could not be confirmed", {
        description: cause instanceof Error
          ? `${cause.message} Check the payment's latest status before retrying.`
          : "Check payment history before trying again.",
      });
      setRetryingId(null);
      setReloadKey(value => value + 1);
    }
  }

  async function downloadReceipt(payment: PaymentWithBooking) {
    setReceiptLoadingId(payment.id);
    try {
      await downloadPaymentReceiptPdf(payment, {
        recipientLabel: "student",
        recipientName: session ? `${session.firstName} ${session.lastName}`.trim() : undefined,
        recipientEmail: session?.email,
      });
    } catch {
      toast.error("Could not generate receipt");
    }
    setReceiptLoadingId(null);
  }

  if (loading && payments.length === 0) return <WorkspaceLoadingScreen fullPage={false} message="Loading payments" />;

  const successfulCount = payments.filter((p) => p.status === "success" || p.status === "successful").length;
  const currentYear = new Date().getFullYear();
  const totalPaidKobo = payments
    .filter((p) => (p.status === "success" || p.status === "successful")
      && (p.confirmed_at ?? p.initiated_at)
      && Number.isFinite(Date.parse(p.confirmed_at ?? p.initiated_at ?? ""))
      && new Date(p.confirmed_at ?? p.initiated_at ?? "").getFullYear() === currentYear)
    .reduce((sum, p) => sum + (p.amount_kobo != null && Number.isFinite(Number(p.amount_kobo)) ? Number(p.amount_kobo) : 0), 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        eyebrow={t("student.payments.title")}
        title={t("student.payments.title")}
        description={t("student.payments.description")}
        actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {payments.length > 0 && (
        <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">
                Successful payments shown
              </p>
              <p className="mt-1 text-xl font-semibold">{successfulCount}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Paid this year (shown)</p>
              <p className="mt-1 text-xl font-semibold">{formatNgn(totalPaidKobo)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">Transactions shown</p>
              <p className="mt-1 text-xl font-semibold">{payments.length}</p>
            </CardContent>
          </Card>
        </div>
          <p className="text-xs text-muted-foreground">Summary figures are based on the latest 50 transactions loaded on this page.</p>
        </>
      )}

      {error && payments.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center">
            <span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span>
            <Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button>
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
          {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden />}{error ? `Showing the last successful payment history. ${error}` : "Refreshing payment history…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : null}</div>}
          {payments.map((p) => {
            const isSuccessful = p.status === "success" || p.status === "successful";
            return (
              <Card key={p.id}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium font-mono">{p.reference || "Payment reference unavailable"}</span>
                        {statusBadge(p.status)}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {p.amount_kobo != null && Number.isFinite(Number(p.amount_kobo)) ? formatNgn(p.amount_kobo) : "Amount awaiting confirmation"} · {p.initiated_at && Number.isFinite(Date.parse(p.initiated_at)) ? formatDateTime(p.initiated_at) : "Date unavailable"}
                      </p>
                      {p.bookings && (
                        <div className="mt-2 space-y-1 rounded-md border border-border bg-muted/20 p-2 text-xs">
                          <div className="flex items-center gap-1">
                            <Home className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                            <span className="font-medium">{p.bookings.properties?.name || "Property details unavailable"}</span>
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
                    <div className="flex shrink-0 flex-wrap justify-end gap-2">
                      {isSuccessful && <Button size="sm" variant="outline" onClick={() => downloadReceipt(p)} disabled={receiptLoadingId === p.id}>
                        {receiptLoadingId === p.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Download className="mr-1 h-4 w-4" aria-hidden />}
                        {t("student.payments.downloadReceipt")}
                      </Button>}
                      {p.status === "failed" && p.bookings?.id && <Button size="sm" onClick={() => retryPayment(p)} disabled={retryingId === p.id}>
                        {retryingId === p.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="mr-1 h-4 w-4" aria-hidden />}
                        {retryingId === p.id ? "Starting…" : "Retry payment"}
                      </Button>}
                    </div>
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
