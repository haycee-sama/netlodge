"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Loader2, AlertCircle, ArrowLeft, LogIn, LogOut, Clock,
  Calendar, Home, Receipt, TrendingDown, History,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

// ─── Types matching the GET /api/v1/landlord/bookings/[id] response ───

interface BookingDetail {
  id: string;
  reference: string;
  status: string;
  check_in_date: string;
  check_out_date: string;
  rental_period: string;
  hold_expires_at: string | null;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  notes: string | null;
  student_id: string;
  properties: { id: string; name: string; slug: string; address: string | null } | null;
  booking_items: { id: string; unit_id: string; unit_name_snapshot: string; unit_type_snapshot: string; rent_kobo_snapshot: number }[];
  booking_cost_breakdowns: {
    rent_kobo: number; service_fee_kobo: number; finding_fee_kobo: number;
    legal_fee_kobo: number; caution_fee_kobo: number; total_kobo: number;
    currency: string; rental_period: string;
    service_fee_rate_pct: number; finding_fee_rate_pct: number;
    referrer_user_id: string | null; fee_rule_version: string | null;
  }[];
  booking_status_history: { previous_status: string; new_status: string; changed_by: string; changed_at: string; reason: string | null; source: string | null }[];
  booking_cancellations: { cancelled_by: string; reason: string; cancelled_at: string }[];
  booking_checkins: { checked_in_by: string; checked_in_at: string }[];
  booking_checkouts: { checked_out_by: string; checked_out_at: string }[];
}

// ─── Helpers ───

function koboToNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(kobo / 100);
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    confirmed: "default",
    checked_in: "default",
    occupied: "default",
    completed: "default",
    checked_out: "secondary",
    pending_payment: "outline",
    payment_processing: "outline",
    draft: "secondary",
    cancelled: "destructive",
    expired: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

function fmtDateTime(d: string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-NG", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const UNIT_TYPE_LABELS: Record<string, string> = {
  single_room: "Single room", self_contain: "Self-contain", shared_room: "Shared room",
  bed_space: "Bed space", apartment: "Apartment", studio: "Studio",
};

// ─── Main component ───

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params.id;

  const [booking, setBooking] = React.useState<BookingDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionLoading, setActionLoading] = React.useState<"checkin" | "checkout" | null>(null);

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
        const res = await fetch(`/api/v1/landlord/bookings/${bookingId}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => null)) as { data?: BookingDetail; error?: { message?: string } } | null;
        if (!res.ok) throw new Error(json?.error?.message ?? `Could not load booking details (HTTP ${res.status}).`);
        if (!json?.data) throw new Error("Booking details are unavailable or you no longer have access.");
        if (active) setBooking(json.data);
      } catch (cause) {
        if (!active) return;
        setError(timedOut
          ? "Loading booking details took too long. Please try again."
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
  }, [bookingId, reloadKey]);

  async function refreshBooking() {
    setReloadKey(value => value + 1);
  }

  async function doCheckIn() {
    if (actionLoading) return;
    setActionLoading("checkin");
    try {
      const res = await fetch(`/api/v1/landlord/bookings/${bookingId}/check-in`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Check-in failed (HTTP ${res.status}).`);
      toast.success("Guest checked in", { description: "Booking status updated." });
      await refreshBooking();
    } catch (cause) {
      toast.error("Check-in failed", { description: cause instanceof Error ? cause.message : "Please try again." });
    } finally {
      setActionLoading(null);
    }
  }

  async function doCheckOut() {
    if (actionLoading) return;
    setActionLoading("checkout");
    try {
      const res = await fetch(`/api/v1/landlord/bookings/${bookingId}/check-out`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
      });
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? `Check-out failed (HTTP ${res.status}).`);
      toast.success("Guest checked out", { description: "Booking status updated." });
      await refreshBooking();
    } catch (cause) {
      toast.error("Check-out failed", { description: cause instanceof Error ? cause.message : "Please try again." });
    } finally {
      setActionLoading(null);
    }
  }

  if (loading) return <div className="flex items-center justify-center py-12" role="status" aria-label="Loading booking"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  if (error) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/landlord/bookings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to bookings</Link>
      <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
    </div>
  );

  if (!booking) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/landlord/bookings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to bookings</Link>
      <Card><CardContent className="p-6 text-sm text-muted-foreground">Booking not found.</CardContent></Card>
    </div>
  );

  const cost = booking.booking_cost_breakdowns?.[0];
  const checkin = booking.booking_checkins?.[0];
  const checkout = booking.booking_checkouts?.[0];
  const cancellation = booking.booking_cancellations?.[0];

  const canCheckIn = booking.status === "confirmed";
  const canCheckOut = booking.status === "checked_in" || booking.status === "occupied";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <Link href="/landlord/bookings" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to bookings</Link>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{booking.reference}</h1>
          {statusBadge(booking.status)}
        </div>
        <p className="text-sm text-muted-foreground">Created {fmtDateTime(booking.created_at)}</p>
      </div>

      {/* Action buttons */}
      {(canCheckIn || canCheckOut) && (
        <Card><CardContent className="flex items-center justify-between gap-3 p-4">
          <div className="text-sm text-muted-foreground">
            {canCheckIn && <p>The booking is confirmed. Check in the guest when they arrive.</p>}
            {canCheckOut && <p>The guest is currently checked in. Check them out when they leave.</p>}
          </div>
          <div className="flex gap-2">
            {canCheckIn && (
              <Button onClick={doCheckIn} disabled={actionLoading !== null}>
                {actionLoading === "checkin" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <LogIn className="mr-2 h-4 w-4" aria-hidden />}
                Check in
              </Button>
            )}
            {canCheckOut && (
              <Button onClick={doCheckOut} disabled={actionLoading !== null} variant="outline">
                {actionLoading === "checkout" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="mr-2 h-4 w-4" aria-hidden />}
                Check out
              </Button>
            )}
          </div>
        </CardContent></Card>
      )}

      {/* Property + dates */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Home className="h-4 w-4" aria-hidden /> Property</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            <p className="text-sm font-medium">{booking.properties?.name ?? "Unknown"}</p>
            {booking.properties?.address && <p className="text-xs text-muted-foreground">{booking.properties.address}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Calendar className="h-4 w-4" aria-hidden /> Stay dates</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            <p className="text-sm"><span className="text-muted-foreground">Check in:</span> {fmtDate(booking.check_in_date)}</p>
            <p className="text-sm"><span className="text-muted-foreground">Check out:</span> {fmtDate(booking.check_out_date)}</p>
            <p className="text-xs text-muted-foreground capitalize">{booking.rental_period} rental</p>
          </CardContent>
        </Card>
      </div>

      {/* Check-in/out records */}
      {(checkin || checkout) && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Clock className="h-4 w-4" aria-hidden /> Check-in / check-out records</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            {checkin && <p className="text-sm"><span className="text-muted-foreground">Checked in:</span> {fmtDateTime(checkin.checked_in_at)}</p>}
            {checkout && <p className="text-sm"><span className="text-muted-foreground">Checked out:</span> {fmtDateTime(checkout.checked_out_at)}</p>}
          </CardContent>
        </Card>
      )}

      {/* Cost breakdown */}
      {cost && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Receipt className="h-4 w-4" aria-hidden /> Cost breakdown</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <CostRow label="Rent" kobo={cost.rent_kobo} />
            <CostRow label="Caution fee" kobo={cost.caution_fee_kobo} />
            <CostRow label="Legal fee" kobo={cost.legal_fee_kobo} />
            <div className="my-2 border-t" />
            <CostRow label={`Service fee (${cost.service_fee_rate_pct}%)`} kobo={cost.service_fee_kobo} muted />
            <CostRow label={`Finding fee (${cost.finding_fee_rate_pct}%)`} kobo={cost.finding_fee_kobo} muted />
            <div className="my-2 border-t" />
            <div className="flex justify-between font-semibold">
              <span>Total</span>
              <span>{koboToNaira(cost.total_kobo)}</span>
            </div>
            <p className="text-xs text-muted-foreground pt-1">Service fee and finding fee are platform charges, set at booking time and non-refundable per the cancellation policy.</p>
          </CardContent>
        </Card>
      )}

      {/* Booked units */}
      {booking.booking_items && booking.booking_items.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Home className="h-4 w-4" aria-hidden /> Booked units</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {booking.booking_items.map(item => (
              <div key={item.id} className="flex items-center justify-between rounded-lg border p-2">
                <div>
                  <p className="text-sm font-medium">{item.unit_name_snapshot}</p>
                  <p className="text-xs text-muted-foreground">{UNIT_TYPE_LABELS[item.unit_type_snapshot] ?? item.unit_type_snapshot}</p>
                </div>
                <span className="text-sm text-muted-foreground">{koboToNaira(item.rent_kobo_snapshot)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Cancellation */}
      {cancellation && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm text-destructive"><TrendingDown className="h-4 w-4" aria-hidden /> Cancellation</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            <p className="text-sm"><span className="text-muted-foreground">Cancelled at:</span> {fmtDateTime(cancellation.cancelled_at)}</p>
            {cancellation.reason && <p className="text-sm"><span className="text-muted-foreground">Reason:</span> {cancellation.reason}</p>}
          </CardContent>
        </Card>
      )}

      {/* Status history */}
      {booking.booking_status_history && booking.booking_status_history.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><History className="h-4 w-4" aria-hidden /> Status history</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              {[...booking.booking_status_history].reverse().map((h, i) => (
                <div key={i} className="flex gap-3 text-sm">
                  <div className="flex flex-col items-center">
                    <div className="h-2 w-2 rounded-full bg-primary" />
                    {i < booking.booking_status_history.length - 1 && <div className="w-px flex-1 bg-border" />}
                  </div>
                  <div className="space-y-0.5 pb-2">
                    <p className="font-medium capitalize">{h.new_status.replace(/_/g, " ")}</p>
                    <p className="text-xs text-muted-foreground">{fmtDateTime(h.changed_at)}</p>
                    {h.reason && <p className="text-xs text-muted-foreground">{h.reason}</p>}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function CostRow({ label, kobo, muted }: { label: string; kobo: number; muted?: boolean }) {
  return (
    <div className={`flex justify-between text-sm ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span>{koboToNaira(kobo)}</span>
    </div>
  );
}
