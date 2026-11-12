"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Loader2, CheckCircle2, XCircle, AlertCircle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/**
 * Paystack payment callback page.
 *
 * Phase 1 fix: the Paystack `callback_url` was previously set to
 * `/bookings/[id]/payment/callback` (in src/app/api/v1/student/bookings/[id]/payment/route.ts:101)
 * but NO such page existed, so after paying, the student landed on a 404.
 * The booking was still confirmed by the Paystack webhook (the webhook is
 * authoritative), but the UX was broken.
 *
 * This page polls `GET /api/v1/student/bookings/[id]` for up to 30 seconds
 * (every 2s) and renders a success/failure/pending state based on the
 * booking's `status` field. The webhook may take a few seconds to process
 * after Paystack redirects the browser here, hence the polling.
 *
 * The page NEVER independently marks a transaction as paid — it only reads
 * the authoritative booking state from the backend.
 */
export default function PaymentCallbackPage() {
  const params = useParams<{ id: string }>();
  const bookingId = params?.id ?? "";
  const [status, setStatus] = React.useState<"loading" | "confirmed" | "pending_payment" | "failed" | "expired" | "error">("loading");
  const [reference, setReference] = React.useState<string | null>(null);
  const [attempts, setAttempts] = React.useState(0);

  React.useEffect(() => {
    if (!bookingId) return;
    let cancelled = false;
    const maxAttempts = 15; // 15 × 2s = 30s max wait

    async function poll() {
      for (let i = 0; i < maxAttempts; i++) {
        if (cancelled) return;
        setAttempts(i + 1);
        try {
          const res = await fetch(`/api/v1/student/bookings/${bookingId}`, {
            credentials: "include",
            headers: { Accept: "application/json" },
          });
          if (res.status === 401) {
            if (!cancelled) setStatus("error");
            return;
          }
          if (res.status === 403) {
            // Account not active yet — keep waiting briefly, then surface.
            if (i >= 5) { if (!cancelled) setStatus("error"); return; }
          } else if (res.ok) {
            const json = (await res.json().catch(() => null)) as {
              data?: { reference?: string; status?: string };
            } | null;
            const st = json?.data?.status;
            const ref = json?.data?.reference ?? null;
            setReference(ref);
            if (st === "confirmed" || st === "checked_in" || st === "occupied" || st === "checked_out" || st === "completed") {
              if (!cancelled) setStatus("confirmed");
              return;
            }
            if (st === "expired") {
              if (!cancelled) setStatus("expired");
              return;
            }
            if (st === "cancelled") {
              if (!cancelled) setStatus("failed");
              return;
            }
            // pending_payment / payment_processing — keep polling
          }
        } catch {
          // network error — keep polling
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!cancelled) setStatus("pending_payment");
    }

    poll();
    return () => { cancelled = true; };
  }, [bookingId]);

  return (
    <div className="mx-auto max-w-md space-y-6 py-12">
      {status === "loading" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-primary" aria-hidden />
            <h2 className="text-lg font-semibold">Confirming your payment…</h2>
            <p className="text-sm text-muted-foreground">
              We&apos;re verifying your payment with Paystack. This usually takes a few seconds.
              {attempts > 0 && ` (attempt ${attempts})`}
            </p>
          </CardContent>
        </Card>
      )}

      {status === "confirmed" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" aria-hidden />
            <h2 className="text-lg font-semibold">Payment confirmed</h2>
            <p className="text-sm text-muted-foreground">
              Your booking is now confirmed. We&apos;ve emailed your receipt and booking details.
            </p>
            {reference && (
              <p className="text-xs text-muted-foreground">
                Booking reference: <span className="font-mono font-medium text-foreground">{reference}</span>
              </p>
            )}
            <div className="flex flex-col gap-2 pt-2">
              <Button asChild><Link href={`/student/bookings`}>View my bookings</Link></Button>
              <Button asChild variant="outline"><Link href="/student">Back to dashboard</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {status === "pending_payment" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-amber-600" aria-hidden />
            <h2 className="text-lg font-semibold">Payment still processing</h2>
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t confirm your payment yet. This can happen if Paystack is still processing the transaction.
              Your booking will be confirmed automatically once the webhook arrives — usually within a minute.
            </p>
            {reference && (
              <p className="text-xs text-muted-foreground">
                Booking reference: <span className="font-mono font-medium text-foreground">{reference}</span>
              </p>
            )}
            <div className="flex flex-col gap-2 pt-2">
              <Button asChild><Link href={`/student/bookings`}>View my bookings</Link></Button>
              <Button asChild variant="outline"><Link href="/student">Back to dashboard</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {status === "expired" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <XCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden />
            <h2 className="text-lg font-semibold">Booking expired</h2>
            <p className="text-sm text-muted-foreground">
              The reservation hold on this room expired before the payment was confirmed.
              If you were charged, please contact support with your payment receipt.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <Button asChild variant="outline"><Link href="/properties">Browse properties</Link></Button>
              <Button asChild variant="outline"><Link href="/student/support">Contact support</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {status === "failed" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <XCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden />
            <h2 className="text-lg font-semibold">Payment failed</h2>
            <p className="text-sm text-muted-foreground">
              The payment could not be completed or the booking was cancelled.
              Please try again or contact support if you were charged.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <Button asChild><Link href={`/student/bookings`}>View my bookings</Link></Button>
              <Button asChild variant="outline"><Link href="/student/support">Contact support</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      {status === "error" && (
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden />
            <h2 className="text-lg font-semibold">Could not verify payment</h2>
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t load your booking details. Please log in and check your bookings list —
              if the payment succeeded, the booking will be confirmed there.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <Button asChild><Link href="/login">Sign in</Link></Button>
              <Button asChild variant="outline"><Link href="/student/support">Contact support</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
