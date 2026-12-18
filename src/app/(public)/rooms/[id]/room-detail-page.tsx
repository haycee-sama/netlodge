"use client";

import * as React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import {
  ArrowLeft, DoorOpen, BedDouble, Bath, Users, Maximize, Loader2,
  CheckCircle2, Lock, AlertCircle, Calendar, ChevronLeft, ChevronRight,
  ImageOff,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { RoomStatusBadge, VerificationBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { fetchRentableUnitById, createBooking, getBookingPricing, type RentableUnitWithRelations } from "@/lib/supabase/property-service";
import { UNIT_TYPE_LABELS, RENTAL_PERIOD_LABELS, FACILITY_LABELS } from "@/lib/types";
import { formatNgn } from "@/lib/utils/format";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n/context";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { authHref } from "@/lib/auth/return-to";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function RoomDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session } = useAuth();
  const { t } = useI18n();
  const [room, setRoom] = React.useState<RentableUnitWithRelations | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [checkIn, setCheckIn] = React.useState("");
  const [accept, setAccept] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  // Reuse a booking key after ambiguous network failures to prevent duplicates.
  const bookingIdempotencyKey = React.useRef<string | null>(null);
  // Authoritative pricing fetched from the server (get_booking_pricing RPC).
  // The same function is called inside create_booking() to compute the stored
  // amounts, so the displayed summary and the stored total can never diverge.
  // pricingError is set if the RPC fails — the booking UI must not display a
  // misleading total that omits fees, and booking is blocked until pricing
  // loads successfully.
  const [pricing, setPricing] = React.useState<{
    baseRentKobo: number;
    additionalChargesKobo: number;
    cautionDepositKobo: number;
    commissionRatePct: number;
    commissionKobo: number;
    serviceFeeRatePct: number;
    serviceFeeKobo: number;
    legalFeeRatePct: number;
    legalFeeKobo: number;
    totalKobo: number;
    periodDays: number;
    rentalPeriod: string;
    isRenewal: boolean;
  } | null>(null);
  const [pricingError, setPricingError] = React.useState<string | null>(null);

  React.useEffect(() => {
    // A route change to a different room starts a new booking intent.
    bookingIdempotencyKey.current = null;
    if (!params.id) return;
    fetchRentableUnitById(params.id).then(async (res) => {
      if (res.error || !res.data) {
        setError(res.error ?? "Room not found");
        setLoading(false);
        return;
      }
      setRoom(res.data);
      if (searchParams?.get("intent") === "book") {
        const requestedDate = searchParams.get("checkIn") ?? "";
        if (requestedDate) setCheckIn(requestedDate);
        setAccept(true);
        setConfirmOpen(true);
      }


      // Fetch the authoritative pricing breakdown from the server. Pass the
      // student ID so the pricing engine can exclude one-time fees (caution +
      // legal) already paid for this property (same-property renewal rule).
      const priceRes = await getBookingPricing({
        unitId: res.data.id,
        rentalPeriod: res.data.rental_period ?? "annual",
        studentId: session?.userId,
      });
      if (priceRes.data) {
        setPricing(priceRes.data);
        setPricingError(null);
      } else {
        setPricingError(priceRes.error ?? t("roomDetail.pricingUnavailable"));
      }
      if (searchParams?.get("intent") === "book") setConfirmOpen(true);
      setLoading(false);
    });
  }, [params.id, searchParams]);

  // Display values derived from the authoritative server-side pricing.
  // If pricing is unavailable, display values are NOT shown — the UI shows a
  // pricing-unavailable state and blocks booking instead of a misleading
  // total that omits fees.
  const pricingReady = !!pricing && !pricingError;
  const baseRent = pricing?.baseRentKobo ?? 0;
  const additionalCharges = pricing?.additionalChargesKobo ?? 0;
  const cautionDeposit = pricing?.cautionDepositKobo ?? 0;
  const commissionRatePct = pricing?.commissionRatePct ?? 0;
  const commissionKobo = pricing?.commissionKobo ?? 0;
  const isRenewal = pricing?.isRenewal ?? false;
  const serviceFeeRatePct = pricing?.serviceFeeRatePct ?? 0;
  const serviceFee = pricing?.serviceFeeKobo ?? 0;
  const legalFeeRatePct = pricing?.legalFeeRatePct ?? 0;
  const legalFee = pricing?.legalFeeKobo ?? 0;
  const total = pricing?.totalKobo ?? 0;

  const isAvailable = room?.status === "available";
  const isStudent = session?.role === "student";
  const isAuthenticated = !!session;
  const isSupabaseAuth = session?.authenticated === true;

  async function handleBooking() {
    if (submitting) return;
    if (!room) return;
    if (!session) {
      const returnTo = `/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`;
      setConfirmOpen(false);
      router.push(authHref("/login", returnTo));
      return;
    }
    if (!isStudent) {
      toast.error(t("roomDetail.signUpToBook"));
      setConfirmOpen(false);
      return;
    }
    if (!checkIn) {
      toast.error(t("roomDetail.selectCheckIn"));
      return;
    }
    if (!accept) {
      toast.error(t("roomDetail.acceptTerms"));
      return;
    }
    if (!isSupabaseAuth) {
      setConfirmOpen(false);
      router.push(authHref("/register", `/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`));
      return;
    }
    if (!pricingReady) {
      toast.error(t("roomDetail.pricingUnavailable"), {
        description: t("roomDetail.pricingUnavailable"),
      });
      return;
    }

    setSubmitting(true);
    try {
      // Compute checkOut from the landlord-configured period duration.
      // The server validates this matches the period type (±2 day tolerance).
      const rp = room.rental_period ?? "annual";
      const periodDays =
        rp === "annual" ? 365 :
        rp === "quarterly" ? 91 :
        rp === "semester" ? 152 :
        rp === "biannual" ? 183 : 30;
      const checkOut = new Date(`${checkIn}T00:00:00.000Z`);
      checkOut.setUTCDate(checkOut.getUTCDate() + periodDays);

      // Generate once per booking intent and reuse on retries.
      bookingIdempotencyKey.current ??= (
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : room.id + "-" + checkIn + "-" + Date.now()
      );
      const result = await createBooking({
        unitId: room.id,
        propertyId: room.property_id,
        checkIn,
        checkOut: checkOut.toISOString().slice(0, 10),
        rentalPeriod: rp,
        idempotencyKey: bookingIdempotencyKey.current,
      });

      if (result.error) {
        const errLower = result.error.toLowerCase();
        if (result.errorCode === "student_verification_required") {
          toast.error("Student verification required", {
            description: "Complete your KYC verification and wait for approval before booking accommodation.",
            action: { label: "Complete KYC", onClick: () => router.push("/student/kyc") },
          });
        } else if (errLower.includes("profile") || errLower.includes("onboarding") || errLower.includes("complete")) {
          toast.error("Complete your profile first", {
            description: "You need to complete your student profile before booking. It takes less than 2 minutes.",
            action: { label: "Go to onboarding", onClick: () => router.push("/student/onboarding") },
          });
        } else if (errLower.includes("student") && errLower.includes("role")) {
          toast.error(t("roomDetail.bookingFailed"), {
            description: "Only student accounts can book accommodation.",
          });
        } else {
          toast.error(t("roomDetail.bookingFailed"), { description: result.error });
        }
        // Keep the confirmation open so the student can see the error and retry safely.
      } else if (result.data) {
        bookingIdempotencyKey.current = null;
        toast.success(t("roomDetail.holdPlaced.title"), {
          description: t("roomDetail.holdPlaced.description"),
        });
        setConfirmOpen(false);
        router.push("/student/bookings");
      }
    } catch (e) {
      toast.error(t("roomDetail.couldNotCreateBooking"), {
        description: e instanceof Error ? e.message : t("common.retry"),
      });
      // Keep the dialog open after unexpected/network failures; retries reuse the same key.
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex items-center justify-center py-16">
          <LoadingIndicator size="lg" label={t("roomDetail.loading")} className="text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <Card>
          <CardContent className="p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="mt-2 font-medium">{t("roomDetail.notFound.title")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t("roomDetail.notFound.description")}</p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/properties">{t("roomDetail.backToProperty")}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const renewFrom = searchParams?.get("renew_from");

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 pb-28 sm:px-6 lg:px-8 lg:pb-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/properties"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> {t("roomDetail.backToProperty")}</Link>
      </Button>

      {renewFrom && (
        <div className="mb-6 rounded-lg border border-primary/20 bg-primary/5 p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden />
            <div>
              <p className="font-medium text-primary">Renewing your booking</p>
              <p className="text-sm text-muted-foreground">
                You're booking this room as a renewal. Your previous booking details will be carried over
                once payment is confirmed.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <RoomStatusBadge status={room.status as any} />
            <Badge variant="outline">{(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type}</Badge>
            {room.floors && <Badge variant="outline">{room.floors.label}</Badge>}
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{room.identifier}</h1>
        </div>
        <Price kobo={room.annual_rent_kobo} period={`/${(RENTAL_PERIOD_LABELS as any)[room.rental_period]?.split(" ")[0]?.toLowerCase() ?? "yr"}`} className="text-2xl" />
      </div>

      {/* Image carousel — shows all unit_images so students see exactly
          what they're booking. Each room differs in color, space, layout. */}
      <RoomImageGallery images={room.unit_images ?? []} identifier={room.identifier} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {/* Quick stats — only show fields that exist in the actual schema.
              bedrooms, bathrooms, size_sqm, furnishing are NOT in the units
              table, so their stat cards are removed rather than showing
              misleading zeros. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card><CardContent className="flex items-center gap-3 p-4">
              <Users className="h-5 w-5 text-primary" aria-hidden />
              <div><p className="text-xs text-muted-foreground">{t("roomDetail.capacity")}</p><p className="font-semibold">{room.capacity} {room.capacity === 1 ? t("roomDetail.person") : t("roomDetail.people")}</p></div>
            </CardContent></Card>
            {room.available_from && (
              <Card><CardContent className="flex items-center gap-3 p-4">
                <Calendar className="h-5 w-5 text-primary" aria-hidden />
                <div><p className="text-xs text-muted-foreground">Available from</p><p className="font-semibold">{new Date(room.available_from).toLocaleDateString()}</p></div>
              </CardContent></Card>
            )}
          </div>

          {/* Facilities */}
          <Card>
            <CardHeader><CardTitle className="text-base">{t("roomDetail.facilities")}</CardTitle></CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(room.unit_facilities ?? []).map((f) => (
                  <div key={f.facility} className="flex items-center gap-2 rounded-lg border border-border bg-card p-3">
                    <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                    <span className="text-sm">{FACILITY_LABELS[f.facility] ?? f.facility.replace(/_/g, " ")}</span>
                  </div>
                ))}
                {(room.unit_facilities ?? []).length === 0 && (
                  <div className="col-span-full rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                    No facilities listed for this unit.
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Booking terms */}
          {room.booking_terms && (
            <Card>
              <CardHeader><CardTitle className="text-base">{t("roomDetail.bookingTerms")}</CardTitle></CardHeader>
              <CardContent><p className="text-sm text-foreground/90 text-pretty">{room.booking_terms}</p></CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar — Booking */}
        <aside id="booking-panel" className="scroll-mt-24 space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card>
            <CardHeader><CardTitle className="text-base">{t("booking.placeHold")}</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!isAvailable && (
                <div className="flex items-start gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{t("roomDetail.unitCurrently")} <strong>{room.status.replace(/_/g, " ")}</strong>.</span>
                </div>
              )}

              {isAvailable && !isAuthenticated && (
                <div className="flex items-start gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>Sign in as a student to book this unit. <Link href={authHref("/login", `/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="text-primary hover:underline">{t("common.signIn")}</Link></span>
                </div>
              )}

              {isAvailable && isAuthenticated && !isStudent && (
                <div className="flex items-start gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{t("roomDetail.signUpToBook")}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="check-in">{t("roomDetail.checkInDate")}</Label>
                <input
                  id="check-in"
                  type="date"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={checkIn}
                  onChange={(e) => {
                    setCheckIn(e.target.value);
                    bookingIdempotencyKey.current = null;
                  }}
                  min={new Date().toISOString().slice(0, 10)}
                  disabled={!isAvailable}
                />
              </div>

              <label className="flex items-start gap-2 pt-1 text-xs" htmlFor="accept-terms">
                <Checkbox id="accept-terms" checked={accept} onCheckedChange={(v) => setAccept(v === true)} className="mt-0.5" disabled={!isAvailable} />
                <span className="text-muted-foreground">
                  {t("roomDetail.acceptTerms")}
                </span>
              </label>

              <AlertDialog open={confirmOpen} onOpenChange={(open) => { if (!submitting) setConfirmOpen(open); }}>
                <AlertDialogTrigger asChild>
                  <Button className="w-full" disabled={!isAvailable || (!!session && !isStudent) || !checkIn || !accept || submitting || !pricingReady} onClick={() => setConfirmOpen(true)}>
                    <Lock className="mr-2 h-4 w-4" aria-hidden />
                    {t("roomDetail.placeHold")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("roomDetail.confirmHold")} — {room.identifier}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("roomDetail.holdPlaced.description")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={submitting}>{t("common.cancel")}</AlertDialogCancel>
                    <Button
                      type="button"
                      data-testid="confirm-booking"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void handleBooking();
                      }}
                      disabled={submitting}
                    >
                      {submitting ? "…" : t("roomDetail.confirmHold")}
                    </Button>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              {!isAuthenticated && (
                <p className="text-xs text-muted-foreground">
                  <Link href={authHref("/login", `/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="text-primary hover:underline">{t("common.signIn")}</Link>{" "}
                  <Link href={authHref("/register", `/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="text-primary hover:underline">{t("common.signUp")}</Link>
                </p>
              )}

              {isAuthenticated && !isSupabaseAuth && (
                <p className="rounded-md bg-warning/10 p-2 text-xs text-warning-foreground">
                  <span>{t("roomDetail.signInRealAccount")}</span>
                </p>
              )}
            </CardContent>
          </Card>

          {/* Pricing */}
          <Card>
            <CardHeader><CardTitle className="text-base">{t("roomDetail.pricingBreakdown")}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {pricingError ? (
                <div className="flex items-start gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>
                    {t("roomDetail.pricingUnavailable")}
                  </span>
                </div>
              ) : !pricingReady ? (
                <div className="flex items-start gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{t("common.loading")}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between"><span className="text-muted-foreground">{t("roomDetail.baseRent")} <span className="block text-xs text-muted-foreground/70">Paid to landlord for the rental period</span></span><span>{formatNgn(baseRent)}</span></div>
                  {(room.additional_charges ?? []).map((c) => (
                    <div key={c.id} className="flex justify-between text-muted-foreground">
                      <span>{c.label} <span className="text-xs">({c.frequency})</span></span>
                      <span>{formatNgn(c.amount_kobo)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("roomDetail.cautionDeposit")} <span className="block text-xs text-muted-foreground/70">Refundable at move-out</span></span><span>{formatNgn(cautionDeposit)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Agent fee ({(commissionRatePct * 100).toFixed(1)}%) {isRenewal && <span className="ml-1 rounded bg-success/10 px-1.5 py-0.5 text-xs text-success">Waived — same property</span>} <span className="block text-xs text-muted-foreground/70">{isRenewal ? "No agent fee for renewals or re-bookings at the same property" : "Finder's fee for locating accommodation"}</span></span><span>{formatNgn(commissionKobo)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Legal fee <span className="block text-xs text-muted-foreground/70">Tenancy agreement preparation</span></span><span>{formatNgn(legalFee)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>{t("roomDetail.serviceFee")} ({(serviceFeeRatePct * 100).toFixed(1)}%) <span className="block text-xs text-destructive">Non-refundable platform fee</span></span><span>{formatNgn(serviceFee)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between font-semibold">
                    <span>{t("roomDetail.total")}</span><span>{formatNgn(total)}</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Annual rent</p>
            <Price kobo={room.annual_rent_kobo} period="/yr" className="text-lg font-semibold" />
          </div>
          <Button
            className="shrink-0"
            disabled={!isAvailable}
            onClick={() => document.getElementById("booking-panel")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            {isAvailable ? "Continue to booking" : "Unavailable"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ─── Room Image Gallery (with video + 360 panorama support) ─────────
// A carousel that shows all unit_images for a room. Supports three media
// types: image (default), video (HTML5 player), and panorama (drag-to-pan
// 360 viewer). Media type is determined by the `media_type` column added
// in migration 0034.

interface RoomImage {
  id: string;
  public_url: string | null;
  storage_path: string;
  alt_text: string;
  position: number;
  media_type?: "image" | "video" | "panorama";
  video_url?: string | null;
  panorama_url?: string | null;
}

// Simple drag-to-pan 360 panorama viewer (no external library needed).
function PanoramaViewer({ src, alt }: { src: string; alt: string }) {
  const { t } = useI18n();
  const [offset, setOffset] = React.useState(0);
  const [isDragging, setIsDragging] = React.useState(false);
  const startXRef = React.useRef(0);
  const startOffsetRef = React.useRef(0);

  function onPointerDown(e: React.PointerEvent) {
    setIsDragging(true);
    startXRef.current = e.clientX;
    startOffsetRef.current = offset;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!isDragging) return;
    const delta = e.clientX - startXRef.current;
    // Allow full 360° drag: image is 200% wide, so range is [-100, 0]
    // Wrap around when reaching edges for seamless panning
    let newOffset = startOffsetRef.current + delta / 6;
    if (newOffset > 0) newOffset = -100;
    if (newOffset < -100) newOffset = 0;
    setOffset(newOffset);
  }
  function onPointerUp() {
    setIsDragging(false);
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden touch-none"
      style={{ cursor: isDragging ? "grabbing" : "grab" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <img
        src={src}
        alt={alt}
        className="absolute top-0 h-full select-none"
        style={{
          width: "200%",
          left: 0,
          transform: `translateX(${offset}%)`,
          transition: isDragging ? "none" : "transform 0.3s ease",
          objectFit: "cover",
        }}
        draggable={false}
      />
      {/* Drag hint */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background/80 px-3 py-1 text-xs text-muted-foreground backdrop-blur-sm">
        {t("roomDetail.dragToLook")}
      </div>
    </div>
  );
}

// Media type badge for thumbnails
function MediaBadge({ type }: { type?: string }) {
  if (!type || type === "image") return null;
  const config: Record<string, { label: string; icon: string }> = {
    video: { label: "Video", icon: "🎬" },
    panorama: { label: "360°", icon: "🌐" },
  };
  const c = config[type];
  if (!c) return null;
  return (
    <span className="absolute left-1 top-1 rounded bg-black/70 px-1 py-0.5 text-[9px] font-medium text-white">
      {c.icon} {c.label}
    </span>
  );
}

function RoomImageGallery({ images, identifier }: { images: RoomImage[]; identifier: string }) {
  const { t } = useI18n();
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [imageOpen, setImageOpen] = React.useState(false);
  const sorted = [...images].sort((a, b) => a.position - b.position);

  if (sorted.length === 0) {
    return (
      <div className="mt-6 flex aspect-[16/9] items-center justify-center rounded-xl border border-border bg-muted">
        <div className="flex flex-col items-center gap-2 text-muted-foreground">
          <ImageOff className="h-8 w-8" aria-hidden />
          <p className="text-sm">{t("roomDetail.noPhotos.title")}</p>
          <p className="text-xs">{t("roomDetail.noPhotos.desc")}</p>
        </div>
      </div>
    );
  }

  const current = sorted[activeIndex];
  const mediaType = current.media_type ?? "image";

  function goPrev() {
    setActiveIndex((i) => (i === 0 ? sorted.length - 1 : i - 1));
  }
  function goNext() {
    setActiveIndex((i) => (i === sorted.length - 1 ? 0 : i + 1));
  }

  return (
    <div className="mt-6 space-y-3">
      {/* Main media display */}
      <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-border bg-muted">
        {mediaType === "video" && current.video_url ? (
          // Video player
          <video
            src={current.video_url}
            poster={current.public_url ?? undefined}
            controls
            className="h-full w-full object-cover"
            aria-label={current.alt_text || t("roomDetail.videoAlt", { x: identifier })}
          />
        ) : mediaType === "panorama" && (current.panorama_url ?? current.public_url) ? (
          // 360 panorama viewer
          <PanoramaViewer
            src={current.panorama_url ?? current.public_url!}
            alt={current.alt_text || t("roomDetail.panoramaAlt", { x: identifier })}
          />
        ) : current.public_url ? (
          // Regular image
          <SafeImage
            src={current.public_url}
            alt={current.alt_text || t("roomDetail.photoAlt", { x: identifier, y: activeIndex + 1 })}
            fill
            sizes="(max-width: 1024px) 100vw, 66vw"
            className="object-cover"
            priority
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <DoorOpen className="h-10 w-10" aria-hidden />
          </div>
        )}

        {mediaType === "image" && current.public_url && (
          <button type="button" onClick={() => setImageOpen(true)} aria-label={t("roomDetail.expandPhoto", { x: activeIndex + 1, y: sorted.length })}
            className="absolute inset-0 z-10 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" />
        )}

        {/* Prev/Next buttons (only if more than 1 item) */}
        {sorted.length > 1 && mediaType !== "video" && (
          <>
            <button
              onClick={goPrev}
              aria-label={t("roomDetail.previous")}
              className="absolute left-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/90 shadow-sm backdrop-blur-sm transition-all hover:scale-110 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button
              onClick={goNext}
              aria-label={t("roomDetail.next")}
              className="absolute right-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background/90 shadow-sm backdrop-blur-sm transition-all hover:scale-110 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>

            {/* Counter */}
            <div className="absolute bottom-3 right-3 z-20 rounded-md bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground backdrop-blur-sm">
              {activeIndex + 1} / {sorted.length}
            </div>
          </>
        )}

        {/* Media type indicator (top-left) */}
        {mediaType !== "image" && (
          <div className="absolute left-3 top-3 z-20 rounded-md bg-background/90 px-2 py-1 text-xs font-medium text-foreground backdrop-blur-sm">
            {mediaType === "video" ? t("roomDetail.video") : t("roomDetail.tour360")}
          </div>
        )}
      </div>

      <Dialog open={imageOpen} onOpenChange={setImageOpen}>
        <DialogContent showCloseButton className="h-[96dvh] w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] border-0 bg-black p-2 sm:h-[94dvh] sm:w-[94vw] sm:max-w-[94vw]">
          <DialogTitle className="sr-only">{current.alt_text || t("roomDetail.photoAlt", { x: identifier, y: activeIndex + 1 })}</DialogTitle>
          <DialogDescription className="sr-only">{t("roomDetail.fullScreenPreview")}</DialogDescription>
          <div className="flex h-full min-h-0 items-center justify-center">
            {current.public_url && <img src={current.public_url} alt={current.alt_text || t("roomDetail.photoAlt", { x: identifier, y: activeIndex + 1 })} className="max-h-full max-w-full object-contain" />}
          </div>
        </DialogContent>
      </Dialog>

      {/* Thumbnail strip (only if more than 1 item) */}
      {sorted.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {sorted.map((img, i) => {
            const mt = img.media_type ?? "image";
            const thumbUrl = mt === "video" ? img.public_url : (img.panorama_url ?? img.public_url);
            return (
              <button
                key={img.id}
                onClick={() => setActiveIndex(i)}
                aria-label={t("roomDetail.viewMedia", { x: mt, y: i + 1 })}
                aria-pressed={i === activeIndex}
                className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-md border-2 transition-all ${
                  i === activeIndex
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-border opacity-60 hover:opacity-100"
                }`}
              >
                {thumbUrl ? (
                  <SafeImage
                    src={thumbUrl}
                    alt=""
                    fill
                    sizes="96px"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <DoorOpen className="h-4 w-4 text-muted-foreground" aria-hidden />
                  </div>
                )}
                <MediaBadge type={mt} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
