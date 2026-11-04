"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft, Loader2, CreditCard, ShieldCheck, CheckCircle2, AlertCircle,
  Clock, XCircle, Banknote, Receipt, RefreshCw, AlertTriangle, Star,
  MessageSquare, Download, Calendar, LogIn, LogOut,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-components";
import { BookingStatusBadge, PaymentStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn, formatDate, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";

const workflowSteps = [
  { step: "availability_check", label: "Availability check" },
  { step: "temporary_hold", label: "Temporary hold" },
  { step: "booking_creation", label: "Booking created" },
  { step: "payment_initiation", label: "Payment initiated" },
  { step: "payment_confirmation", label: "Payment confirmed" },
  { step: "booking_confirmation", label: "Booking confirmed" },
  { step: "payment_reconciliation", label: "Reconciled" },
  { step: "refund_or_payout", label: "Payout/refund" },
];

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session } = useAuth();
  const [booking, setBooking] = React.useState<any>(null);
  const [payments, setPayments] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [paying, setPaying] = React.useState(false);
  const [disputeDialogOpen, setDisputeDialogOpen] = React.useState(false);
  const [disputeSubject, setDisputeSubject] = React.useState("");
  const [disputeDescription, setDisputeDescription] = React.useState("");
  const [filingDispute, setFilingDispute] = React.useState(false);
  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const [reviewRating, setReviewRating] = React.useState(5);
  const [reviewTitle, setReviewTitle] = React.useState("");
  const [reviewBody, setReviewBody] = React.useState("");
  const [submittingReview, setSubmittingReview] = React.useState(false);
  // B.1 action buttons state
  const [modifyDialogOpen, setModifyDialogOpen] = React.useState(false);
  const [newCheckIn, setNewCheckIn] = React.useState("");
  const [newCheckOut, setNewCheckOut] = React.useState("");
  const [modifyReason, setModifyReason] = React.useState("");
  const [submittingModify, setSubmittingModify] = React.useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = React.useState(false);
  const [moveType, setMoveType] = React.useState<"move_in" | "move_out">("move_in");
  const [moveNotes, setMoveNotes] = React.useState("");
  const [movePhotos, setMovePhotos] = React.useState<string[]>([]);
  const [submittingMove, setSubmittingMove] = React.useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = React.useState(false);
  const isSupabaseAuth = session?.authenticated === true;

  const paymentStatus = searchParams.get("payment");

  React.useEffect(() => {
    if (!params.id || !isSupabaseAuth) { setLoading(false); return; }
    const supabase = createClient();
    Promise.all([
      supabase.from("bookings").select("*, rentable_units(*), properties(*)").eq("id", params.id).single(),
      supabase.from("payments").select("*").eq("booking_id", params.id).order("initiated_at", { ascending: false }),
    ]).then(([bookingRes, paymentsRes]) => {
      if (bookingRes.data) setBooking(bookingRes.data);
      if (paymentsRes.data) setPayments(paymentsRes.data);
      setLoading(false);
    });
  }, [params.id, isSupabaseAuth]);

  // Show payment result toast
  React.useEffect(() => {
    if (paymentStatus === "success") {
      toast.success("Payment confirmed!", { description: "Your booking has been confirmed." });
    } else if (paymentStatus === "pending") {
      toast.info("Payment pending", { description: "We're verifying your payment. Please check back shortly." });
    } else if (paymentStatus === "failed") {
      toast.error("Payment failed", { description: "Your payment was not completed. You can try again." });
    } else if (paymentStatus === "error") {
      toast.error("Payment error", { description: "Something went wrong. Please contact support if the issue persists." });
    } else if (paymentStatus === "needs-reconciliation") {
      toast.warning("Payment received", { description: "Your payment was received but your booking needs manual review. Our team will contact you." });
    }
  }, [paymentStatus]);

  async function handlePay() {
    if (!booking || !isSupabaseAuth) return;
    setPaying(true);
    try {
      const response = await fetch("/api/payments/initiate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });

      const data = await response.json();

      if (!response.ok) {
        toast.error("Payment initialization failed", { description: data.error });
        return;
      }

      // Redirect to Paystack's authorization URL
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
      }
    } catch (e) {
      toast.error("Payment initialization failed", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setPaying(false);
    }
  }

  async function handleCancel() {
    if (!booking) return;
    // Compute refund preview based on check-in distance
    const checkInDate = new Date(booking.check_in);
    const now = new Date();
    const daysUntilCheckIn = Math.ceil((checkInDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    let refundPct = 0;
    let refundNote = "";
    if (daysUntilCheckIn > 7) { refundPct = 100; refundNote = "Full refund (>7 days before check-in)."; }
    else if (daysUntilCheckIn > 1) { refundPct = 50; refundNote = "50% refund (24h–7d before check-in)."; }
    else { refundPct = 0; refundNote = "No refund (<24h before check-in)."; }
    const refundAmount = Math.round(Number(booking.paid_kobo ?? 0) * refundPct / 100);
    const msg = `Cancel this booking?\n\nRefund: ${refundPct}% (${formatNgn(refundAmount)})\n${refundNote}\n\nThe room will be released for other students.`;
    if (!confirm(msg)) return;
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_booking", {
        p_booking_id: booking.id,
        p_reason: "Cancelled by student",
      });
      if (error) {
        toast.error("Could not cancel booking", { description: error.message });
      } else {
        toast.success("Booking cancelled", { description: refundPct > 0 ? `${refundPct}% refund (${formatNgn(refundAmount)}) will be processed.` : "No refund applicable." });
        router.push("/student/bookings");
      }
    } catch (e) {
      toast.error("Could not cancel booking");
    }
  }

  // B.1: Download receipt — uses the existing receipt-pdf.ts utility
  async function handleDownloadReceipt() {
    if (!booking || payments.length === 0) {
      toast.error("No confirmed payment to generate a receipt for.");
      return;
    }
    const confirmedPayment = payments.find(p => p.status === "confirmed" || p.confirmed_by_backend) ?? payments[0];
    setDownloadingReceipt(true);
    try {
      const { downloadPaymentReceiptPdf } = await import("@/lib/utils/receipt-pdf");
      await downloadPaymentReceiptPdf({ ...confirmedPayment, bookings: booking });
      toast.success("Receipt downloaded");
    } catch (e: any) {
      toast.error("Failed to generate receipt", { description: e.message });
    } finally {
      setDownloadingReceipt(false);
    }
  }

  // B.1: Modify dates — POST /api/booking-modifications
  async function handleModifyDates() {
    if (!booking || !newCheckIn || !newCheckOut) {
      toast.error("New check-in and check-out dates are required");
      return;
    }
    if (modifyReason.trim().length < 10) {
      toast.error("Reason required", { description: "Please provide a reason (at least 10 characters) for your modification request." });
      return;
    }
    setSubmittingModify(true);
    try {
      const res = await fetch("/api/booking-modifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bookingId: booking.id,
          requestedCheckIn: newCheckIn,
          requestedCheckOut: newCheckOut,
          reason: modifyReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error("Failed to request modification", { description: data.error });
      } else {
        toast.success("Modification requested", { description: "The landlord will review your request." });
        setModifyDialogOpen(false);
        setNewCheckIn(""); setNewCheckOut(""); setModifyReason("");
      }
    } catch (e: any) {
      toast.error("Failed to request modification", { description: e.message });
    } finally {
      setSubmittingModify(false);
    }
  }

  // B.1: Record move-in/out — POST /api/bookings/[id]/move-in-out
  async function handleMoveInOut() {
    if (!booking || movePhotos.length < 1) {
      toast.error("At least 1 photo is required for move-in/out evidence");
      return;
    }
    if (movePhotos.length > 3) {
      toast.error("Too many photos", { description: "Maximum 3 photos are allowed for move-in/out evidence." });
      return;
    }
    setSubmittingMove(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/move-in-out`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: moveType,
          photos: movePhotos,
          notes: moveNotes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(`Failed to record ${moveType === "move_in" ? "move-in" : "move-out"}`, { description: data.error });
      } else {
        toast.success(`${moveType === "move_in" ? "Move-in" : "Move-out"} recorded`, { description: "Evidence has been saved." });
        setMoveDialogOpen(false);
        setMoveNotes(""); setMovePhotos([]);
      }
    } catch (e: any) {
      toast.error(`Failed to record ${moveType === "move_in" ? "move-in" : "move-out"}`, { description: e.message });
    } finally {
      setSubmittingMove(false);
    }
  }

  // B.1: Upload move-in/out photo
  async function handleMovePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("roomId", booking?.rentable_units?.id ?? "");
      const res = await fetch("/api/uploads/room-photo", { method: "POST", body: formData, credentials: "include" });
      const data = await res.json();
      if (data.publicUrl) {
        setMovePhotos(prev => [...prev, data.publicUrl]);
      } else {
        toast.error(`Failed to upload ${file.name}`, { description: data.error });
      }
    }
  }

  async function handleFileDispute() {
    if (!booking) return;
    if (!disputeSubject.trim() || disputeDescription.trim().length < 20) {
      toast.error("Subject and a detailed description (min 20 chars) are required");
      return;
    }
    setFilingDispute(true);
    try {
      const res = await fetch("/api/admin/finance/disputes/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bookingId: booking.id,
          subject: disputeSubject.trim(),
          description: disputeDescription.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error("Failed to file dispute", { description: data.error });
      } else {
        toast.success("Dispute filed", {
          description: "A finance admin will investigate. You'll be notified of updates.",
        });
        setDisputeDialogOpen(false);
        setDisputeSubject("");
        setDisputeDescription("");
        router.refresh();
      }
    } catch (e) {
      toast.error("Failed to file dispute");
    } finally {
      setFilingDispute(false);
    }
  }

  async function handleSubmitReview() {
    if (!booking) return;
    if (!reviewTitle.trim() || reviewTitle.trim().length < 3) {
      toast.error("Title must be at least 3 characters");
      return;
    }
    setSubmittingReview(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bookingId: booking.id,
          overallRating: reviewRating,
          title: reviewTitle.trim(),
          body: reviewBody.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error("Failed to submit review", { description: data.error });
      } else {
        toast.success("Review submitted", {
          description: "Thank you for sharing your experience!",
        });
        setReviewDialogOpen(false);
        setReviewTitle("");
        setReviewBody("");
        setReviewRating(5);
        router.refresh();
      }
    } catch (e) {
      toast.error("Failed to submit review");
    } finally {
      setSubmittingReview(false);
    }
  }

  if (loading) {
    return <div className="mx-auto max-w-5xl"><div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div></div>;
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Booking details" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Sign in with a real account to view booking details.
        </CardContent></Card>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Booking not found" />
        <Button asChild variant="outline"><Link href="/student/bookings">Back to bookings</Link></Button>
      </div>
    );
  }

  const currentStepIndex = workflowSteps.findIndex((s) => s.step === booking.current_step);
  const isCancellable = ["pending_payment", "payment_initiated"].includes(booking.status);
  const needsPayment = booking.outstanding_kobo > 0 && ["pending_payment", "payment_initiated"].includes(booking.status);
  const isConfirmed = booking.status === "confirmed" || booking.status === "active";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Button asChild variant="ghost" size="sm"><Link href="/student/bookings"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back to bookings</Link></Button>

      <PageHeader
        eyebrow={booking.reference}
        title="Booking detail"
        description={`Placed ${formatRelativeTime(booking.created_at)}`}
        actions={<BookingStatusBadge status={booking.status} />}
      />

      {/* Payment result banner */}
      {paymentStatus === "success" && (
        <Card className="border-success/30 bg-success/5">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-success">
            <CheckCircle2 className="h-5 w-5" aria-hidden />
            <span>Payment confirmed! Your booking is now active.</span>
          </CardContent>
        </Card>
      )}
      {paymentStatus === "pending" && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-warning-foreground">
            <Clock className="h-5 w-5" aria-hidden />
            <span>Payment is being verified. Please check back in a few minutes.</span>
          </CardContent>
        </Card>
      )}
      {paymentStatus === "failed" && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
            <XCircle className="h-5 w-5" aria-hidden />
            <span>Payment was not completed. You can try again below.</span>
          </CardContent>
        </Card>
      )}

      {/* Workflow tracker */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> Secure booking workflow</CardTitle></CardHeader>
        <CardContent>
          <ol className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {workflowSteps.map((s, i) => {
              const done = i < currentStepIndex;
              const active = i === currentStepIndex;
              return (
                <li key={s.step} className="space-y-1.5">
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-success text-success-foreground" : active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                    {done ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : i + 1}
                  </span>
                  <p className={`text-xs ${active ? "font-medium text-foreground" : "text-muted-foreground"}`}>{s.label}</p>
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {/* Property & room */}
          <Card>
            <CardHeader><CardTitle className="text-base">Property & unit</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {booking.properties && (
                <div>
                  <p className="font-medium">{booking.properties.name}</p>
                  <p className="text-xs text-muted-foreground">{booking.properties.public_address_line}</p>
                </div>
              )}
              <Separator />
              {booking.rentable_units && (
                <div>
                  <p className="font-medium">Unit {booking.rentable_units.identifier}</p>
                  <p className="text-xs text-muted-foreground capitalize">{booking.rentable_units.unit_type?.replace(/_/g, " ")}</p>
                </div>
              )}
              <Separator />
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-xs text-muted-foreground">Check-in</p><p className="font-medium">{formatDate(booking.check_in)}</p></div>
                <div><p className="text-xs text-muted-foreground">Check-out</p><p className="font-medium">{formatDate(booking.check_out)}</p></div>
              </div>
            </CardContent>
          </Card>

          {/* Payment history */}
          {payments.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Payments</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y divide-border">
                  {payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium">{p.reference}</p>
                          <PaymentStatusBadge status={p.status} />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {p.channel} · {formatRelativeTime(p.initiated_at)}
                          {p.gateway_reference && ` · ${p.gateway_reference}`}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium">{formatNgn(p.amount_kobo)}</p>
                        {p.confirmed_by_backend && <p className="text-xs text-success">Backend-confirmed</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <aside className="space-y-4">
          {/* Cost summary */}
          <Card>
            <CardHeader><CardTitle className="text-base">Cost summary</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Annual rent <span className="block text-xs text-muted-foreground/70">Paid to landlord for the rental period</span></span><span>{formatNgn(booking.base_rent_kobo)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Additional charges <span className="block text-xs text-muted-foreground/70">Utility bills and property-specific fees</span></span><span>{formatNgn(booking.additional_charges_kobo)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Caution deposit <span className="block text-xs text-muted-foreground/70">Refundable at move-out, held by landlord</span></span><span>{formatNgn(booking.caution_deposit_kobo)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>Legal fee <span className="block text-xs text-muted-foreground/70">Tenancy agreement preparation, non-refundable</span></span><span>{formatNgn(booking.legal_fee_kobo ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Service fee <span className="block text-xs text-destructive">Non-refundable platform fee</span></span><span>{formatNgn(booking.service_fee_kobo)}</span></div>
              <Separator />
              <div className="flex justify-between font-semibold"><span>Total</span><span>{formatNgn(booking.total_kobo)}</span></div>
              <Separator />
              <div className="flex justify-between text-success"><span>Paid</span><span>{formatNgn(booking.paid_kobo)}</span></div>
              {booking.outstanding_kobo > 0 && (
                <div className="flex justify-between text-destructive"><span>Outstanding</span><span>{formatNgn(booking.outstanding_kobo)}</span></div>
              )}
            </CardContent>
          </Card>

          {/* Payment action */}
          {needsPayment && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="space-y-3 p-5">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" aria-hidden />
                  <p className="font-display font-semibold">Outstanding balance</p>
                </div>
                <p className="text-2xl font-bold">{formatNgn(booking.outstanding_kobo)}</p>
                <p className="text-xs text-muted-foreground">
                  Payment is processed by Paystack. Your booking is confirmed only after the backend confirms payment.
                </p>
                <Button className="w-full" onClick={handlePay} disabled={paying}>
                  {paying ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Redirecting…</> : <><CreditCard className="mr-2 h-4 w-4" aria-hidden /> Pay {formatNgn(booking.outstanding_kobo)}</>}
                </Button>
                {booking.hold_expires_at && (
                  <p className="flex items-center justify-center gap-1 text-xs text-warning-foreground">
                    <Clock className="h-3 w-3" aria-hidden />
                    Hold expires {formatRelativeTime(booking.hold_expires_at)}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Confirmed state */}
          {isConfirmed && (
            <Card className="border-success/30 bg-success/5">
              <CardContent className="space-y-2 p-5 text-sm">
                <div className="flex items-center gap-2 text-success">
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                  <p className="font-medium">Booking confirmed</p>
                </div>
                <p className="text-muted-foreground">
                  The exact property address has been shared with you. Contact your landlord to arrange move-in.
                </p>
                {booking.properties && (
                  <div className="rounded-md bg-background p-3 text-xs">
                    <p className="font-medium">Private address</p>
                    <p className="text-muted-foreground">{booking.properties.private_address_line}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* B.1: Action buttons — Message landlord, Download receipt, Modify dates */}
          {isConfirmed && (
            <div className="space-y-2">
              <Button asChild variant="outline" className="w-full">
                <Link href="/student/messages"><MessageSquare className="mr-2 h-4 w-4" /> Message landlord</Link>
              </Button>
              <Button variant="outline" className="w-full" onClick={handleDownloadReceipt} disabled={downloadingReceipt || payments.length === 0}>
                {downloadingReceipt ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Generating…</> : <><Download className="mr-2 h-4 w-4" /> Download receipt</>}
              </Button>
              <Button variant="outline" className="w-full" onClick={() => setModifyDialogOpen(true)}>
                <Calendar className="mr-2 h-4 w-4" /> Modify dates
              </Button>
            </div>
          )}

          {/* B.1: Move-in/out buttons */}
          {booking.status === "active" && (
            <div className="space-y-2">
              <Button variant="outline" className="w-full" onClick={() => { setMoveType("move_in"); setMoveDialogOpen(true); }}>
                <LogIn className="mr-2 h-4 w-4" /> Record move-in
              </Button>
              <Button variant="outline" className="w-full" onClick={() => { setMoveType("move_out"); setMoveDialogOpen(true); }}>
                <LogOut className="mr-2 h-4 w-4" /> Record move-out
              </Button>
            </div>
          )}

          {/* Cancel — extended to confirmed bookings with refund preview */}
          {(isCancellable || booking.status === "confirmed") && (
            <Button variant="outline" className="w-full border-destructive/40 text-destructive hover:bg-destructive/10" onClick={handleCancel}>
              Cancel booking
            </Button>
          )}

          {/* Renew booking — available for active or completed bookings */}
          {booking.status && ["active", "completed"].includes(booking.status) && booking.rentable_units?.id && (
            <Button asChild variant="outline" className="w-full border-primary/40 text-primary hover:bg-primary/10">
              <Link href={`/rooms/${booking.rentable_units.id}?renew_from=${booking.id}`}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Renew booking
              </Link>
            </Button>
          )}

          {/* File dispute — available for confirmed/active/completed bookings */}
          {booking.status && ["confirmed", "active", "completed"].includes(booking.status) && (
            <Button
              variant="outline"
              className="w-full border-warning/40 text-warning-foreground hover:bg-warning/10"
              onClick={() => setDisputeDialogOpen(true)}
            >
              <AlertTriangle className="mr-2 h-4 w-4" />
              File a dispute
            </Button>
          )}

          {/* Leave a review — available for active/completed bookings */}
          {booking.status && ["active", "completed"].includes(booking.status) && (
            <Button
              variant="outline"
              className="w-full border-primary/40 text-primary hover:bg-primary/10"
              onClick={() => setReviewDialogOpen(true)}
            >
              <Star className="mr-2 h-4 w-4" />
              Leave a review
            </Button>
          )}
        </aside>
      </div>

      {/* B.1: Modify dates dialog */}
      <Dialog open={modifyDialogOpen} onOpenChange={setModifyDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Modify booking dates</DialogTitle>
            <DialogDescription>Request new check-in/check-out dates. The landlord must approve the change.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-checkin">New check-in</Label>
                <Input id="new-checkin" type="date" value={newCheckIn} onChange={(e) => setNewCheckIn(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-checkout">New check-out</Label>
                <Input id="new-checkout" type="date" value={newCheckOut} onChange={(e) => setNewCheckOut(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="modify-reason">Reason <span className="text-destructive">*</span></Label>
              <Textarea id="modify-reason" value={modifyReason} onChange={(e) => setModifyReason(e.target.value)} rows={3} placeholder="Explain why you need to change dates (min 10 characters)" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModifyDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleModifyDates} disabled={submittingModify || !newCheckIn || !newCheckOut}>
              {submittingModify ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Submitting…</> : "Request modification"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* B.1: Move-in/out dialog */}
      <Dialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{moveType === "move_in" ? "Record move-in" : "Record move-out"}</DialogTitle>
            <DialogDescription>Upload photos as evidence of the room condition. This protects both you and the landlord.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label htmlFor="move-photos">Photos (at least 1 required)</Label>
              <input id="move-photos" type="file" multiple accept="image/*" onChange={handleMovePhotoUpload} className="text-sm" />
              {movePhotos.length > 0 && (
                <p className="text-xs text-success mt-1">{movePhotos.length} photo(s) uploaded</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="move-notes">Notes (optional)</Label>
              <Textarea id="move-notes" value={moveNotes} onChange={(e) => setMoveNotes(e.target.value)} rows={3} placeholder="Any observations about the room condition…" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleMoveInOut} disabled={submittingMove || movePhotos.length < 1 || movePhotos.length > 3}>
              {submittingMove ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…</> : `Record ${moveType === "move_in" ? "move-in" : "move-out"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dispute filing dialog */}
      <Dialog open={disputeDialogOpen} onOpenChange={setDisputeDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning-foreground" />
              File a dispute
            </DialogTitle>
            <DialogDescription>
              File a dispute for booking {booking?.reference}. A finance admin will investigate
              and both you and the landlord will be notified of updates.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning-foreground">
              <p>Only file a dispute if you have a genuine grievance (e.g., room not as described, landlord breached terms, payment issues). Frivolous disputes may result in account suspension.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="disputeSubject">Subject <span className="text-destructive">*</span></Label>
              <Input id="disputeSubject" value={disputeSubject} onChange={(e) => setDisputeSubject(e.target.value)} placeholder="e.g., Room condition not as described" maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="disputeDescription">Description <span className="text-destructive">*</span></Label>
              <Textarea id="disputeDescription" value={disputeDescription} onChange={(e) => setDisputeDescription(e.target.value)} placeholder="Describe the issue in detail (minimum 20 characters)…" rows={5} maxLength={5000} />
              <p className="text-xs text-muted-foreground">{disputeDescription.length}/5000 characters</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisputeDialogOpen(false)} disabled={filingDispute}>Cancel</Button>
            <Button onClick={handleFileDispute} disabled={filingDispute || !disputeSubject.trim() || disputeDescription.trim().length < 20}>
              {filingDispute ? <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Filing…</> : <><AlertTriangle className="mr-2 h-3.5 w-3.5" /> File dispute</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Review submission dialog */}
      <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Star className="h-4 w-4 text-primary" />
              Leave a review
            </DialogTitle>
            <DialogDescription>
              Share your experience with {booking?.properties?.name ?? "this property"}.
              Your review helps other students make informed decisions.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Overall rating <span className="text-destructive">*</span></Label>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className="p-1"
                    aria-label={`${star} star${star !== 1 ? "s" : ""}`}
                  >
                    <Star
                      className={`h-6 w-6 ${star <= reviewRating ? "fill-primary text-primary" : "text-muted-foreground"}`}
                    />
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reviewTitle">Title <span className="text-destructive">*</span></Label>
              <Input
                id="reviewTitle"
                value={reviewTitle}
                onChange={(e) => setReviewTitle(e.target.value)}
                placeholder="e.g., Great value for money"
                maxLength={200}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reviewBody">Your review</Label>
              <Textarea
                id="reviewBody"
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder="Tell others about your experience…"
                rows={4}
                maxLength={2000}
              />
              <p className="text-xs text-muted-foreground">{reviewBody.length}/2000</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewDialogOpen(false)} disabled={submittingReview}>Cancel</Button>
            <Button onClick={handleSubmitReview} disabled={submittingReview || reviewTitle.trim().length < 3}>
              {submittingReview ? <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Submitting…</> : <><Star className="mr-2 h-3.5 w-3.5" /> Submit review</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
