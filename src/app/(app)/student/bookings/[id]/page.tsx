"use client";
import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, ArrowLeft, CreditCard, Download, Calendar, Home, XCircle, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { formatNgn } from "@/lib/utils/format";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { downloadPaymentReceiptPdf } from "@/lib/utils/receipt-pdf";
import type { PaymentWithBooking } from "@/lib/supabase/payment-service";

interface BookingDetail {
  id: string;
  reference: string;
  status: string;
  check_in_date: string;
  check_out_date: string;
  rental_period: string;
  hold_expires_at: string | null;
  created_at: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  status_history?: Array<{ previous_status: string | null; new_status: string; changed_at: string; reason: string | null; source: string }>;
  property: {
    id: string;
    name: string;
    slug: string;
    address?: string | null;
    city?: string | null;
    state?: string | null;
  } | null;
  unit: {
    unit_id: string;
    unit_name_snapshot: string;
    unit_type_snapshot: string;
    rent_kobo_snapshot: number;
  } | null;
  cost: {
    rent_kobo?: number;
    service_fee_kobo?: number;
    finding_fee_kobo?: number;
    legal_fee_kobo?: number;
    caution_fee_kobo?: number;
    total_kobo: number;
    currency: string;
    rental_period?: string;
  } | null;
}

interface PaymentAttempt {
  id: string;
  reference: string;
  status: string;
  amount_kobo: number;
  currency: string;
  reconciliation_status: string | null;
  created_at: string;
  updated_at: string;
}

function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" || s === "expired" ? "destructive" : s === "completed" || s === "checked_out" ? "outline" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const [booking, setBooking] = React.useState<BookingDetail | null>(null);
  const [payments, setPayments] = React.useState<PaymentAttempt[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionLoading, setActionLoading] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [paymentError, setPaymentError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!params.id) return;
    const controller = new AbortController();
    let active = true;
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setLoading(true);
    setError(null);
    setPaymentError(null);

    void (async () => {
      try {
        const res = await fetch(`/api/v1/student/bookings/${params.id}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: BookingDetail; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load booking details (HTTP ${res.status}).`);
        if (!json?.data) throw new Error("Booking details are unavailable. The booking may have been removed or you may no longer have access.");
        if (active) setBooking(json.data);

        // Payment history is secondary: its failure must not hide valid booking details.
        type PaymentAttemptApiRow = Omit<PaymentAttempt, "id"> & {
          id?: string;
          payment_attempt_id?: string;
        };
        try {
          const payRes = await fetch(`/api/v1/student/bookings/${params.id}/payment`, {
            credentials: "include",
            headers: { Accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          });
          const payJson = (await payRes.json().catch(() => null)) as {
            data?: PaymentAttemptApiRow[] | { attempts?: PaymentAttemptApiRow[] };
            error?: { message?: string };
          } | null;
          if (!payRes.ok || payJson?.data == null) {
            if (active) setPaymentError(payJson?.error?.message ?? "Payment history is temporarily unavailable.");
          } else {
            const payload = payJson.data;
            const attempts: PaymentAttemptApiRow[] = Array.isArray(payload)
              ? payload
              : Array.isArray(payload.attempts) ? payload.attempts : [];
            if (!Array.isArray(payload) && !Array.isArray(payload.attempts)) {
              if (active) setPaymentError("Payment history returned an unexpected response.");
            } else if (active) {
              setPayments(attempts
                .map((attempt) => ({ ...attempt, id: attempt.id ?? attempt.payment_attempt_id ?? "" }))
                .filter((attempt) => Boolean(attempt.id)));
            }
          }
        } catch {
          if (active && !controller.signal.aborted) setPaymentError("Payment history could not be loaded. You can retry it below.");
        }
      } catch (cause) {
        if (!active) return;
        setError(timedOut
          ? "Loading this booking took too long. Please try again."
          : cause instanceof Error ? cause.message : "Could not connect to NetLodge. Check your connection and try again.");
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
  }, [params.id, reloadKey]);

  async function initiatePayment() {
    if (!booking || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/student/bookings/${booking.id}/payment`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: {
          authorization_url?: string;
          reference?: string;
          payment_status?: "success" | "reconciliation_required";
        };
        error?: { message?: string };
      } | null;

      if (res.ok && json?.data?.payment_status === "success") {
        toast.success("Payment confirmed", { description: "Your booking has been updated." });
        setReloadKey(value => value + 1);
        return;
      }
      if (res.ok && json?.data?.payment_status === "reconciliation_required") {
        toast.warning("Payment received — review required", {
          description: "Do not pay again. NetLodge has recorded the provider confirmation and flagged the payment for reconciliation.",
        });
        setReloadKey(value => value + 1);
        return;
      }

      const authorizationUrl = json?.data?.authorization_url;
      if (!res.ok || !authorizationUrl) {
        toast.error("Payment initialization failed", {
          description: json?.error?.message ?? `HTTP ${res.status}. Please try again.`,
        });
        return;
      }

      // Only hand off to Paystack's hosted checkout; never trust an arbitrary
      // redirect URL returned by an API response.
      let checkoutUrl: URL;
      try {
        checkoutUrl = new URL(authorizationUrl);
      } catch {
        toast.error("Payment initialization failed", { description: "The checkout link was invalid. Please try again." });
        return;
      }
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.paystack.com") {
        toast.error("Payment initialization failed", { description: "The checkout provider returned an untrusted link." });
        return;
      }
      window.location.assign(checkoutUrl.toString());
    } catch {
      toast.error("Could not connect to the payment service", { description: "Your booking remains unchanged. Check your connection and retry payment." });
    } finally {
      setActionLoading(false);
    }
  }

  async function cancelBooking() {
    if (!booking || actionLoading) return;
    if (!confirm("Cancel this booking? The hold will be released and the unit will become available to other students.")) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/student/bookings/${booking.id}/cancel`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ reason: "Cancelled by student" }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { booking_id?: string; cancelled?: boolean };
        error?: { message?: string };
      } | null;
      if (!res.ok || json?.data?.cancelled !== true) {
        toast.error("Could not cancel booking", {
          description: json?.error?.message ?? `HTTP ${res.status}. The booking status may have changed; refresh and check before retrying.`,
        });
        return;
      }

      toast.success("Booking cancelled", { description: "The booking history has been updated." });
      // Keep the student on this booking so the cancelled status and timeline
      // remain visible; the list is still available through Back to bookings.
      setReloadKey((value) => value + 1);
    } catch {
      toast.error("Could not reach NetLodge", { description: "We could not confirm the cancellation. Refresh the booking before trying again." });
    } finally {
      setActionLoading(false);
    }
  }

  async function downloadReceipt() {
    if (!booking) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/student/bookings/${booking.id}/receipt`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { data?: PaymentWithBooking; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        toast.error("Could not generate receipt", { description: json?.error?.message ?? `HTTP ${res.status}` });
        setActionLoading(false);
        return;
      }
      // Hand off to the client-side jsPDF generator — produces a branded
      // PDF with the NetLodge logo, full breakdown, booking & payment info.
      await downloadPaymentReceiptPdf(json.data, {
        recipientLabel: "student",
        recipientName: session ? `${session.firstName} ${session.lastName}`.trim() : undefined,
        recipientEmail: session?.email,
      });
    } catch {
      toast.error("Network error");
    }
    setActionLoading(false);
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Loading booking" />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm" className="mb-2">
        <Link href="/student/bookings"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back to bookings</Link>
      </Button>

      {error ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : booking ? (
        <>
          <PageHeader eyebrow="Booking" title={booking.reference || "Booking details"} description={booking.created_at && Number.isFinite(Date.parse(booking.created_at)) ? `Booked on ${new Date(booking.created_at).toLocaleDateString()}` : "Booking date unavailable"} />

          {/* Status + actions */}
          <Card>
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Status:</span>
                  {statusBadge(booking.status)}
                </div>
              </div>

              {["pending_payment", "payment_processing"].includes(booking.status) && booking.hold_expires_at && Number.isFinite(Date.parse(booking.hold_expires_at)) && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                  <div>
                    <p className="font-medium text-amber-700 dark:text-amber-500">Payment required</p>
                    <p className="text-xs text-muted-foreground">
                      Your hold expires on {Number.isFinite(Date.parse(booking.hold_expires_at)) ? new Date(booking.hold_expires_at).toLocaleString() : "a date that is currently unavailable"}. Complete payment before then to secure your booking.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {["pending_payment", "payment_processing"].includes(booking.status) && (
                  <>
                    <Button onClick={initiatePayment} disabled={actionLoading}>
                      {actionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <CreditCard className="mr-2 h-4 w-4" aria-hidden />}
                      {payments[0]?.status === "failed" ? "Retry payment" : "Pay now"}
                    </Button>
                    <Button onClick={cancelBooking} disabled={actionLoading} variant="outline">
                      <XCircle className="mr-2 h-4 w-4" aria-hidden /> Cancel booking
                    </Button>
                  </>
                )}
                {["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(booking.status) && (
                  <Button onClick={downloadReceipt} disabled={actionLoading} variant="outline">
                    {actionLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Download className="mr-2 h-4 w-4" aria-hidden />}
                    Download receipt
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Property + unit info */}
          <Card>
            <CardHeader><CardTitle className="text-base">Accommodation</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {booking.property && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Home className="h-4 w-4 text-muted-foreground" aria-hidden />
                    <Link href={`/properties/${booking.property.slug}`} className="font-medium hover:underline">{booking.property.name}</Link>
                  </div>
                  {(booking.property.address || booking.property.city) && (
                    <p className="ml-6 text-xs text-muted-foreground">
                      {[booking.property.address, booking.property.city, booking.property.state].filter(Boolean).join(", ")}
                    </p>
                  )}
                </div>
              )}
              {booking.unit && (
                <div className="ml-6 space-y-1 text-muted-foreground">
                  <p>Unit: <span className="font-medium text-foreground">{booking.unit.unit_name_snapshot}</span></p>
                  <p>Type: <span className="capitalize">{booking.unit.unit_type_snapshot?.replace(/_/g, " ")}</span></p>
                  {booking.unit.rent_kobo_snapshot > 0 && (
                    <p>Base rent: <span className="font-medium text-foreground">{formatNgn(booking.unit.rent_kobo_snapshot)}</span></p>
                  )}
                </div>
              )}
              <Separator />
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span>{booking.check_in_date && Number.isFinite(Date.parse(booking.check_in_date)) ? new Date(booking.check_in_date).toLocaleDateString() : "Date unavailable"} to {booking.check_out_date && Number.isFinite(Date.parse(booking.check_out_date)) ? new Date(booking.check_out_date).toLocaleDateString() : "Date unavailable"}</span>
              </div>
              <p className="text-xs text-muted-foreground">Rental period: <span className="capitalize">{booking.rental_period}</span></p>
            </CardContent>
          </Card>


          {booking.status_history && booking.status_history.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Booking timeline</CardTitle></CardHeader>
              <CardContent>
                <ol className="space-y-4">
                  {booking.status_history.map((entry, index) => (
                    <li key={entry.changed_at + "-" + index} className="relative flex gap-3">
                      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-medium capitalize">{entry.new_status.replace(/_/g, " ")}</p>
                          <time className="text-xs text-muted-foreground">{entry.changed_at && Number.isFinite(Date.parse(entry.changed_at)) ? new Date(entry.changed_at).toLocaleString() : "Date unavailable"}</time>
                        </div>
                        {entry.reason && <p className="mt-1 text-xs text-muted-foreground">{entry.reason}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}

          {["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(booking.status) && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2 p-4">
                <Button asChild size="sm" variant="outline"><Link href="/student/maintenance">Maintenance</Link></Button>
                <Button asChild size="sm" variant="outline"><Link href="/student/complaints">Complaints</Link></Button>
                <Button asChild size="sm" variant="outline"><Link href="/student/messages">Messages</Link></Button>
              </CardContent>
            </Card>
          )}

          {/* Cost breakdown */}
          {booking.cost && (
            <Card>
              <CardHeader><CardTitle className="text-base">Payment summary</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {booking.cost.rent_kobo != null && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Rent ({booking.cost.rental_period ?? booking.rental_period})</span>
                    <span>{formatNgn(booking.cost.rent_kobo)}</span>
                  </div>
                )}
                {booking.cost.service_fee_kobo != null && booking.cost.service_fee_kobo > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Service fee</span>
                    <span>{formatNgn(booking.cost.service_fee_kobo)}</span>
                  </div>
                )}
                {booking.cost.finding_fee_kobo != null && booking.cost.finding_fee_kobo > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Finding fee</span>
                    <span>{formatNgn(booking.cost.finding_fee_kobo)}</span>
                  </div>
                )}
                {booking.cost.legal_fee_kobo != null && booking.cost.legal_fee_kobo > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Legal fee</span>
                    <span>{formatNgn(booking.cost.legal_fee_kobo)}</span>
                  </div>
                )}
                {booking.cost.caution_fee_kobo != null && booking.cost.caution_fee_kobo > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Caution deposit (refundable)</span>
                    <span>{formatNgn(booking.cost.caution_fee_kobo)}</span>
                  </div>
                )}
                <Separator className="my-2" />
                <div className="flex justify-between font-semibold">
                  <span>Total paid</span>
                  <span>{formatNgn(booking.cost.total_kobo)}</span>
                </div>
                <p className="text-xs text-muted-foreground">Currency: {booking.cost.currency}</p>
              </CardContent>
            </Card>
          )}

          {/* Payment history */}
          {paymentError && <Card><CardContent className="flex items-center justify-between gap-3 p-4 text-sm"><span className="text-destructive">{paymentError}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Retry</Button></CardContent></Card>}
          {payments.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Payment history</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {payments.map((p, i) => (
                  <div key={p.id} className="rounded-lg border border-border p-3 space-y-1 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{p.reference}</span>
                      <Badge variant={p.status === "success" ? "default" : p.status === "failed" ? "destructive" : "secondary"}>{p.status}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">Amount: {formatNgn(p.amount_kobo)} · {new Date(p.created_at).toLocaleString()}</p>
                    {p.reconciliation_status && p.reconciliation_status !== "ok" && (
                      <p className="text-xs text-amber-600">Reconciliation: {p.reconciliation_status}</p>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Cancellation info */}
          {booking.cancelled_at && (
            <Card>
              <CardContent className="p-4 space-y-1 text-sm">
                <p className="font-medium text-destructive">Booking cancelled</p>
                <p className="text-xs text-muted-foreground">Cancelled on {Number.isFinite(Date.parse(booking.cancelled_at)) ? new Date(booking.cancelled_at).toLocaleDateString() : "Date unavailable"}</p>
                {booking.cancellation_reason && <p className="text-xs text-muted-foreground">Reason: {booking.cancellation_reason}</p>}
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Booking not found.</CardContent></Card>
      )}
    </div>
  );
}
