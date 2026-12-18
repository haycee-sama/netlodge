"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Calendar, Download, CreditCard, ChevronRight, Home, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { formatNgn } from "@/lib/utils/format";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/auth-context";
import { downloadPaymentReceiptPdf } from "@/lib/utils/receipt-pdf";
import type { PaymentWithBooking } from "@/lib/supabase/payment-service";

interface Booking {
  id: string;
  reference: string;
  status: string;
  check_in_date: string;
  check_out_date: string;
  rental_period: string;
  hold_expires_at: string | null;
  created_at: string;
  cancelled_at: string | null;
  property: { id: string; name: string; slug: string } | null;
  unit: { unit_id: string; unit_name_snapshot: string; unit_type_snapshot: string; rent_kobo_snapshot: number } | null;
  cost: { total_kobo: number; currency: string } | null;
}

function statusBadge(s: string) {
  const v = s === "confirmed" ? "default" : s === "cancelled" || s === "expired" ? "destructive" : s === "completed" || s === "checked_out" ? "outline" : "secondary";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{(s || "status unavailable").replace(/_/g, " ")}</Badge>;
}

export default function StudentBookingsPage() {
  const { session } = useAuth();
  const [bookings, setBookings] = React.useState<Booking[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [payingId, setPayingId] = React.useState<string | null>(null);
  const [receiptLoadingId, setReceiptLoadingId] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const loadBookings = React.useCallback(async (signal: AbortSignal, didTimeOut: () => boolean) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/student/bookings", {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal,
      });
      const json = (await res.json().catch(() => null)) as { data?: Booking[]; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Could not load bookings (HTTP ${res.status}).`);
      if (!Array.isArray(json?.data)) {
        throw new Error("The booking service returned an unexpected response. Please try again.");
      }
      setBookings(json.data);
    } catch (cause) {
      if (signal.aborted && !didTimeOut()) return;
      setError(didTimeOut() || (cause instanceof Error && cause.name === "AbortError")
        ? "Loading your bookings took too long. Please try again."
        : cause instanceof Error ? cause.message : "Could not load bookings. Check your connection and try again.");
    } finally {
      if (!signal.aborted || didTimeOut()) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    void loadBookings(controller.signal, () => timedOut);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [loadBookings, reloadKey]);

  async function downloadReceipt(bookingId: string) {
    setReceiptLoadingId(bookingId);
    try {
      const res = await fetch(`/api/v1/student/bookings/${bookingId}/receipt`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { data?: PaymentWithBooking; error?: { message?: string } } | null;
      if (!res.ok || !json?.data) {
        toast.error("Could not generate receipt", { description: json?.error?.message ?? `HTTP ${res.status}` });
        setReceiptLoadingId(null);
        return;
      }
      await downloadPaymentReceiptPdf(json.data, {
        recipientLabel: "student",
        recipientName: session ? `${session.firstName} ${session.lastName}`.trim() : undefined,
        recipientEmail: session?.email,
      });
    } catch {
      toast.error("Network error");
    }
    setReceiptLoadingId(null);
  }

  async function payNow(bookingId: string) {
    setPayingId(bookingId);
    try {
      const res = await fetch(`/api/v1/student/bookings/${bookingId}/payment`, {
        method: "POST", credentials: "include",
      });
      const json = (await res.json().catch(() => null)) as { data?: { authorization_url: string }; error?: { message?: string } } | null;
      if (res.ok && json?.data?.authorization_url) {
        window.location.assign(json.data.authorization_url);
      } else {
        toast.error("Payment initialization failed", { description: json?.error?.message ?? `HTTP ${res.status}` });
      }
    } catch {
      toast.error("Network error");
    }
    setPayingId(null);
  }

  if (loading && bookings.length === 0) return <WorkspaceLoadingScreen fullPage={false} message="Loading your bookings" />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Bookings" title="Your bookings" description="View and manage your accommodation bookings." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
      {error && bookings.length === 0 ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : bookings.length === 0 ? (
        <EmptyState icon={<Calendar className="h-5 w-5" aria-hidden />} title="No bookings yet" description="Browse properties and book your accommodation." />
      ) : (
        <div className="space-y-3">
          {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden />}{error ? `Showing the last successful booking data. ${error}` : "Refreshing bookings…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : null}</div>}
          {bookings.map(b => (
            <Card key={b.id} className="transition-colors hover:bg-muted/20">
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <Link href={`/student/bookings/${b.id}`} className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{b.reference || "Booking reference unavailable"}</span>
                    {statusBadge(b.status)}
                  </div>
                  {b.property && (
                    <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
                      <Home className="h-3 w-3 shrink-0" aria-hidden />
                      {b.property.name || "Property details unavailable"}
                    </p>
                  )}
                  {b.unit?.unit_name_snapshot && (
                    <p className="text-xs text-muted-foreground truncate pl-4">
                      Room: <span className="font-medium text-foreground">{b.unit.unit_name_snapshot}</span>
                      {b.unit.unit_type_snapshot && <span className="capitalize"> · {b.unit.unit_type_snapshot.replace(/_/g, " ")}</span>}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {b.check_in_date && Number.isFinite(Date.parse(b.check_in_date)) ? new Date(b.check_in_date).toLocaleDateString() : "Date unavailable"} to {b.check_out_date && Number.isFinite(Date.parse(b.check_out_date)) ? new Date(b.check_out_date).toLocaleDateString() : "Date unavailable"}
                  </p>
                  {b.cost && <p className="text-xs font-medium">{b.cost.total_kobo != null && Number.isFinite(Number(b.cost.total_kobo)) ? formatNgn(b.cost.total_kobo) : "Amount awaiting confirmation"}</p>}
                  {["pending_payment", "payment_processing"].includes(b.status) && b.hold_expires_at && Number.isFinite(Date.parse(b.hold_expires_at)) && (
                    <p className="text-xs text-amber-600">Hold expires {new Date(b.hold_expires_at).toLocaleTimeString()}</p>
                  )}
                </Link>
                <div className="flex shrink-0 gap-2">
                  {["pending_payment", "payment_processing"].includes(b.status) && (
                    <Button size="sm" onClick={() => payNow(b.id)} disabled={payingId === b.id}>
                      {payingId === b.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <CreditCard className="mr-1 h-4 w-4" aria-hidden />}
                      Pay now
                    </Button>
                  )}
                  {["confirmed", "checked_in", "occupied", "checked_out", "completed"].includes(b.status) && (
                    <Button size="sm" variant="ghost" onClick={() => downloadReceipt(b.id)} disabled={receiptLoadingId === b.id}>
                      {receiptLoadingId === b.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden /> : <Download className="mr-1 h-4 w-4" aria-hidden />}
                      Receipt
                    </Button>
                  )}
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/student/bookings/${b.id}`}>
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
