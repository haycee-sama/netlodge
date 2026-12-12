"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Banknote, CheckCircle2, Loader2, ShieldCheck, AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { formatNgn } from "@/lib/utils/format";

type Booking = { id: string; reference: string; status: string; property?: { name?: string } | null };
type Payment = { id: string; reference: string; status: string; amount_kobo: number; bookings?: { id: string; reference: string } | null };
type Bank = { name: string; code: string; longname: string };

export default function NewStudentRefundPage() {
  const [bookings, setBookings] = React.useState<Booking[]>([]);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [banks, setBanks] = React.useState<Bank[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [bookingId, setBookingId] = React.useState("");
  const [paymentId, setPaymentId] = React.useState("");
  const [reason, setReason] = React.useState("booking_cancelled");
  const [details, setDetails] = React.useState("");
  const [bankCode, setBankCode] = React.useState("");
  const [accountNumber, setAccountNumber] = React.useState("");
  const [accountName, setAccountName] = React.useState("");
  const [accountVerified, setAccountVerified] = React.useState(false);
  const [resolving, setResolving] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [ticketId, setTicketId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const existingTicketId = new URLSearchParams(window.location.search).get("ticketId");
    if (existingTicketId) setTicketId(existingTicketId);
  }, []);

  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [bookingResponse, paymentResponse, bankResponse] = await Promise.all([
          fetch("/api/v1/student/bookings?per_page=50", { credentials: "include", cache: "no-store" }),
          fetch("/api/v1/student/payments?page=1&per_page=50", { credentials: "include", cache: "no-store" }),
          fetch("/api/v1/student/refunds/banks", { credentials: "include", cache: "no-store" }),
        ]);
        const [bookingJson, paymentJson, bankJson] = await Promise.all([
          bookingResponse.json().catch(() => null), paymentResponse.json().catch(() => null), bankResponse.json().catch(() => null),
        ]);
        if (!bookingResponse.ok) throw new Error(bookingJson?.error?.message ?? "Could not load bookings");
        if (!paymentResponse.ok) throw new Error(paymentJson?.error?.message ?? "Could not load payments");
        if (!bankResponse.ok) throw new Error(bankJson?.error?.message ?? "Bank directory is unavailable. Try again later.");
        if (active) {
          setBookings(Array.isArray(bookingJson?.data) ? bookingJson.data : []);
          setPayments(Array.isArray(paymentJson?.data) ? paymentJson.data : []);
          setBanks(Array.isArray(bankJson?.data) ? bankJson.data : []);
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load refund request information");
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  const linkedPayments = payments.filter(payment => payment.bookings?.id === bookingId && ["success", "successful"].includes(payment.status));
  const selectedBank = banks.find(bank => bank.code === bankCode);

  async function verifyAccount() {
    if (!/^\d{10}$/.test(accountNumber) || !bankCode) {
      toast.error("Choose a bank and enter a 10-digit account number");
      return;
    }
    setResolving(true);
    setAccountVerified(false);
    setAccountName("");
    try {
      const response = await fetch("/api/v1/student/refunds/resolve-account", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ account_number: accountNumber, bank_code: bankCode }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.data?.account_name) throw new Error(json?.error?.message ?? "Could not verify bank account");
      setAccountName(json.data.account_name);
      setAccountVerified(true);
      toast.success("Bank account verified");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not verify bank account");
    } finally { setResolving(false); }
  }

  async function submitRequest() {
    if (!ticketId && (!bookingId || !paymentId)) { toast.error("Select the booking and successful payment related to this refund"); return; }
    if (!ticketId && details.trim().length < 10) { toast.error("Add at least 10 characters explaining your request"); return; }
    if (!accountVerified || !selectedBank) { toast.error("Verify your refund destination account first"); return; }
    setSubmitting(true);
    try {
      let activeTicketId = ticketId;
      if (!activeTicketId) {
        const response = await fetch("/api/v1/student/refunds", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ booking_id: bookingId, payment_attempt_id: paymentId, reason, details: details.trim() }),
        });
        const json = await response.json().catch(() => null);
        if (!response.ok || !json?.data?.ticket_id) throw new Error(json?.error?.message ?? "Could not create refund request");
        activeTicketId = json.data.ticket_id;
        setTicketId(activeTicketId);
      }
      const destinationResponse = await fetch("/api/v1/student/refunds/" + activeTicketId + "/destination", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ account_number: accountNumber, bank_code: bankCode }),
      });
      const destinationJson = await destinationResponse.json().catch(() => null);
      if (!destinationResponse.ok) throw new Error(destinationJson?.error?.message ?? "Refund request exists, but destination details could not be saved. Retry saving the destination.");
      toast.success("Refund request submitted", { description: "Your request is awaiting review. No refund has been processed yet." });
      window.location.assign("/student/refunds");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not submit refund request");
    } finally { setSubmitting(false); }
  }

  if (loading) return <WorkspaceLoadingScreen fullPage={false} message="Preparing refund request" />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Button asChild variant="ghost" size="sm"><Link href="/student/refunds"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden />Back to refunds</Link></Button>
      <PageHeader eyebrow="Finance" title={ticketId ? "Update refund destination" : "Request a refund"} description={ticketId ? "Verify the updated bank account requested by the payment provider." : "Choose a successful payment, explain the request and verify a destination account for this refund."} />
      {loadError ? <Card><CardContent className="space-y-3 p-5"><p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{loadError}</p><Button variant="outline" onClick={() => window.location.reload()}>Try again</Button></CardContent></Card> : (
        <>
          {ticketId && <div className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 text-primary" aria-hidden /><span>Refund request selected. Verify the updated destination below; it will replace the previous details only because the provider requested an update.</span></div>}
          <Card><CardContent className="space-y-4 p-5">
            <h2 className="font-semibold">Refund request</h2>
            <div className="space-y-1.5"><Label htmlFor="booking">Booking</Label><select id="booking" value={bookingId} onChange={event => { setBookingId(event.target.value); setPaymentId(""); }} disabled={Boolean(ticketId)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Select booking</option>{bookings.map(booking => <option key={booking.id} value={booking.id}>{booking.reference || "Booking reference unavailable"} · {booking.property?.name || "Property details unavailable"} · {booking.status || "Status unavailable"}</option>)}</select>
              {bookings.length === 0 && <p className="text-xs text-muted-foreground">No bookings are available to link to a refund request. A refund must be tied to a booking and a successful payment.</p>}
            </div>
            <div className="space-y-1.5"><Label htmlFor="payment">Successful payment</Label><p className="text-xs text-muted-foreground">Refund requests cover the full successful payment amount.</p><select id="payment" value={paymentId} onChange={event => setPaymentId(event.target.value)} disabled={!bookingId || Boolean(ticketId)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Select successful payment</option>{linkedPayments.map(payment => <option key={payment.id} value={payment.id}>{payment.reference || "Payment reference unavailable"} · {payment.status || "Status unavailable"} · {payment.amount_kobo != null && Number.isFinite(Number(payment.amount_kobo)) ? formatNgn(payment.amount_kobo) : "Amount unavailable"}</option>)}</select>
              {bookingId && linkedPayments.length === 0 && <p className="text-xs text-muted-foreground">No successful payment was found for this booking. Only confirmed successful payments can be submitted for a refund.</p>}
            </div>
            <div className="space-y-1.5"><Label htmlFor="reason">Reason</Label><select id="reason" value={reason} onChange={event => setReason(event.target.value)} disabled={Boolean(ticketId)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="booking_cancelled">Booking cancelled</option><option value="duplicate_payment">Duplicate payment</option><option value="overpayment">Overpayment</option><option value="service_issue">Service issue</option><option value="other">Other</option></select></div>
            <div className="space-y-1.5"><Label htmlFor="details">Additional details</Label><Textarea id="details" value={details} onChange={event => setDetails(event.target.value)} rows={4} maxLength={3000} disabled={Boolean(ticketId)} placeholder="Explain why you are requesting a refund." /></div>
          </CardContent></Card>
          <Card><CardContent className="space-y-4 p-5">
            <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-primary" aria-hidden /><div><h2 className="font-semibold">Refund destination</h2><p className="text-sm text-muted-foreground">These details are collected for this refund only. The account number is encrypted before storage and is not added to your profile.</p></div></div>
            <div className="space-y-1.5"><Label htmlFor="bank">Bank</Label><select id="bank" value={bankCode} onChange={event => { setBankCode(event.target.value); setAccountVerified(false); setAccountName(""); }} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="">Select bank</option>{banks.map(bank => <option key={bank.code} value={bank.code}>{bank.longname || bank.name || "Bank"}</option>)}</select>
              {banks.length === 0 && <p className="text-xs text-muted-foreground">The bank directory returned no options. Refresh this page or try again later.</p>}
            </div>
            <div className="space-y-1.5"><Label htmlFor="account-number">Account number</Label><Input id="account-number" inputMode="numeric" autoComplete="off" maxLength={10} value={accountNumber} onChange={event => { setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10)); setAccountVerified(false); setAccountName(""); }} placeholder="10-digit account number" /></div>
            <Button type="button" variant="outline" onClick={verifyAccount} disabled={resolving || accountNumber.length !== 10 || !bankCode}>{resolving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Banknote className="mr-2 h-4 w-4" aria-hidden />}{resolving ? "Verifying…" : "Verify account"}</Button>
            {accountVerified && <div className="rounded-md bg-muted/50 p-3 text-sm"><p className="font-medium">{accountName}</p><p className="text-xs text-muted-foreground">{selectedBank?.name} · ending {accountNumber.slice(-4)}</p></div>}
          </CardContent></Card>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button asChild variant="outline"><Link href="/student/refunds">Cancel</Link></Button><Button onClick={submitRequest} disabled={submitting || (!ticketId && (!bookingId || !paymentId)) || !accountVerified}>{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}{ticketId ? "Update destination details" : "Submit refund request"}</Button></div>
        </>
      )}
    </div>
  );
}
