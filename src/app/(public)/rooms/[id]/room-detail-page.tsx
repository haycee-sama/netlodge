"use client";

import * as React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import {
  ArrowLeft, DoorOpen, BedDouble, Bath, Users, Maximize, Loader2,
  CheckCircle2, Lock, AlertCircle, Calendar, ChevronLeft, ChevronRight,
  ImageOff, ShieldCheck, Home, Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
    <main className="min-h-screen bg-[linear-gradient(180deg,rgba(17,94,69,0.035)_0%,transparent_22rem)] pb-28 lg:pb-16">
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-10">
        <nav className="mb-5 flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Link href="/properties" className="transition-colors hover:text-foreground">Discover stays</Link><ChevronRight className="h-3 w-3" /><span className="text-foreground">{room.identifier}</span>
        </nav>

        {renewFrom && <div className="mb-5 flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/[0.06] p-4"><CheckCircle2 className="mt-0.5 h-5 w-5 text-primary" /><div><p className="font-semibold text-primary">Welcome back — renewing this room</p><p className="mt-1 text-sm text-muted-foreground">Your previous booking details will be carried over once payment is confirmed.</p></div></div>}

        <section className="mb-7 flex flex-col justify-between gap-4 rounded-[1.75rem] border border-border/70 bg-card/75 p-5 shadow-[0_24px_70px_-52px_rgba(8,38,31,.45)] backdrop-blur-sm sm:p-7 md:flex-row md:items-end">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2"><RoomStatusBadge status={room.status as any} /><Badge variant="outline" className="rounded-full px-3">{(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type}</Badge>{room.floors && <Badge variant="outline" className="rounded-full px-3">{room.floors.label}</Badge>}</div>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl lg:text-[2.8rem]">{room.identifier}</h1>
            <p className="mt-2 text-sm text-muted-foreground">A closer look at the space, amenities and booking costs — before you decide.</p>
          </div>
          <div className="flex items-end justify-between gap-5 md:justify-end"><div className="md:text-right"><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Rental price</p><Price kobo={room.annual_rent_kobo} period={`/${(RENTAL_PERIOD_LABELS as any)[room.rental_period]?.split(" ")[0]?.toLowerCase() ?? "yr"}`} className="text-2xl font-semibold sm:text-3xl" /></div><Button asChild variant="outline" size="sm"><Link href="/properties"><ArrowLeft className="mr-2 h-4 w-4" /> All properties</Link></Button></div>
        </section>

        <section aria-label="Room photos" className="mb-8"><RoomImageGallery images={room.unit_images ?? []} identifier={room.identifier} /></section>

        <div className="grid gap-9 lg:grid-cols-[minmax(0,1fr)_400px] xl:gap-14">
          <div className="min-w-0 space-y-9">
            <section>
              <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">The room, clearly</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Space & essentials</h2><p className="mt-1 text-sm text-muted-foreground">The details that help you picture everyday life here.</p></div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {[
                  {label:"Room type",value:(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type,icon:DoorOpen},
                  {label:"Occupancy",value:`${room.capacity} ${room.capacity === 1 ? "person" : "people"}`,icon:Users},
                  ...(room.bedrooms > 0 ? [{label:"Bedrooms",value:String(room.bedrooms),icon:BedDouble}] : []),
                  ...(room.bathrooms > 0 ? [{label:"Bathrooms",value:String(room.bathrooms),icon:Bath}] : []),
                  ...(room.size_sqm ? [{label:"Floor area",value:`${room.size_sqm} m²`,icon:Maximize}] : []),
                  {label:"Furnishing",value:(room.furnishing || "unfurnished").replace(/_/g," "),icon:Home},
                  ...(room.has_balcony ? [{label:"Outdoor space",value:"Private balcony",icon:Sparkles}] : []),
                  ...(room.has_window ? [{label:"Natural light",value:"Window",icon:Sparkles}] : []),
                ].map(({label,value,icon:Icon}) => <div key={label} className="rounded-2xl border border-border/70 bg-card p-4 shadow-[0_12px_35px_-30px_rgba(8,38,31,.35)]"><Icon className="mb-3 h-4 w-4 text-primary" /><p className="text-sm font-semibold capitalize">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>)}
              </div>
              {room.available_from && <div className="mt-3 flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-4"><Calendar className="h-5 w-5 text-emerald-600" /><div><p className="text-sm font-semibold">Available from {new Date(room.available_from).toLocaleDateString("en-NG",{day:"numeric",month:"long",year:"numeric"})}</p><p className="text-xs text-muted-foreground">Choose your preferred move-in date in the booking panel.</p></div></div>}
            </section>

            <section>
              <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Included amenities</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Room facilities</h2></div>
              {(room.unit_facilities ?? []).length ? <div className="grid gap-2 sm:grid-cols-2">{(room.unit_facilities ?? []).map((f) => <div key={f.facility} className="flex items-center gap-3 rounded-xl border bg-card p-3.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></span><span className="text-sm font-medium">{FACILITY_LABELS[f.facility] ?? f.facility.replace(/_/g," ")}</span></div>)}</div> : <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">No room-specific facilities have been listed.</div>}
            </section>

            {room.booking_terms && <section><div className="mb-3"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Before you book</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Booking terms</h2></div><div className="rounded-2xl border bg-card p-5"><p className="whitespace-pre-line text-sm leading-7 text-muted-foreground">{room.booking_terms}</p></div></section>}

            <div className="flex items-start gap-3 rounded-2xl bg-muted/60 p-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /><div><p className="text-sm font-semibold">Know what you are paying for</p><p className="mt-1 text-xs leading-5 text-muted-foreground">NetLodge shows the booking price breakdown before you place a hold. Review every fee before confirming.</p></div></div>
          </div>

          <aside id="booking-panel" className="scroll-mt-24 space-y-4 lg:sticky lg:top-24 lg:self-start">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-lg shadow-black/[0.03]">
              <div className="bg-primary/[0.06] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Secure your space</p>
                <div className="mt-2 flex items-baseline justify-between gap-3"><Price kobo={room.annual_rent_kobo} period={`/${(RENTAL_PERIOD_LABELS as any)[room.rental_period]?.split(" ")[0]?.toLowerCase() ?? "yr"}`} className="text-2xl font-semibold" /><span className="text-[11px] text-muted-foreground">Listed rent</span></div>
                <p className="mt-1 text-xs text-muted-foreground">Your full cost is calculated below before you place a hold.</p>
              </div>
              <div className="space-y-4 p-5">
                {!isAvailable && <div className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>This room is currently <strong>{room.status.replace(/_/g," ")}</strong>.</span></div>}
                {isAvailable && !isAuthenticated && <div className="rounded-xl bg-muted p-3 text-xs leading-5 text-muted-foreground">Sign in with a student account to book this room. <Link href={authHref("/login",`/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="font-semibold text-primary hover:underline">Sign in</Link></div>}
                {isAvailable && isAuthenticated && !isStudent && <div className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">{t("roomDetail.signUpToBook")}</div>}
                <div className="space-y-1.5"><Label htmlFor="check-in" className="text-xs font-semibold uppercase tracking-wide">Move-in date</Label><input id="check-in" type="date" className="flex h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" value={checkIn} onChange={(e)=>{setCheckIn(e.target.value);bookingIdempotencyKey.current=null;}} min={new Date().toISOString().slice(0,10)} disabled={!isAvailable} /></div>
                <label className="flex cursor-pointer items-start gap-2 pt-1 text-xs leading-5" htmlFor="accept-terms"><Checkbox id="accept-terms" checked={accept} onCheckedChange={(v)=>setAccept(v===true)} className="mt-0.5" disabled={!isAvailable} /><span className="text-muted-foreground">{t("roomDetail.acceptTerms")}</span></label>
                <AlertDialog open={confirmOpen} onOpenChange={(open)=>{if(!submitting)setConfirmOpen(open);}}>
                  <AlertDialogTrigger asChild><Button className="h-12 w-full rounded-xl text-sm font-semibold shadow-sm" disabled={!isAvailable || (!!session && !isStudent) || !checkIn || !accept || submitting || !pricingReady} onClick={()=>setConfirmOpen(true)}><Lock className="mr-2 h-4 w-4" />{t("roomDetail.placeHold")}</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader><AlertDialogTitle>{t("roomDetail.confirmHold")} — {room.identifier}</AlertDialogTitle><AlertDialogDescription>{t("roomDetail.holdPlaced.description")}</AlertDialogDescription></AlertDialogHeader>
                    <AlertDialogFooter><AlertDialogCancel disabled={submitting}>{t("common.cancel")}</AlertDialogCancel><Button type="button" data-testid="confirm-booking" onClick={(event)=>{event.preventDefault();event.stopPropagation();void handleBooking();}} disabled={submitting}>{submitting ? "…" : t("roomDetail.confirmHold")}</Button></AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
                {!isAuthenticated && <p className="text-center text-xs text-muted-foreground"><Link href={authHref("/login",`/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="font-semibold text-primary hover:underline">{t("common.signIn")}</Link>{" · "}<Link href={authHref("/register",`/rooms/${room.id}?intent=book&checkIn=${encodeURIComponent(checkIn)}`)} className="font-semibold text-primary hover:underline">{t("common.signUp")}</Link></p>}
                {isAuthenticated && !isSupabaseAuth && <p className="rounded-lg bg-warning/10 p-3 text-xs text-warning-foreground">{t("roomDetail.signInRealAccount")}</p>}
              </div>
            </div>

            <div className="rounded-2xl border bg-card p-5">
              <div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Transparent pricing</p><h2 className="mt-1 font-display text-xl font-semibold">{t("roomDetail.pricingBreakdown")}</h2></div><Badge variant="outline" className="rounded-full">NGN</Badge></div>
              {pricingError ? <div className="flex items-start gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{t("roomDetail.pricingUnavailable")}</div> : !pricingReady ? <div className="rounded-xl bg-muted p-3 text-xs text-muted-foreground">{t("common.loading")}</div> : <>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Base rent</span><span className="font-medium tabular-nums">{formatNgn(baseRent)}</span></div>
                  {(room.additional_charges ?? []).map((c)=><div key={c.id} className="flex justify-between gap-3"><span className="text-muted-foreground">{c.label} <span className="text-xs">({c.frequency})</span></span><span className="font-medium tabular-nums">{formatNgn(c.amount_kobo)}</span></div>)}
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Caution deposit <span className="block text-[11px]">Refundable at move-out</span></span><span className="font-medium tabular-nums">{formatNgn(cautionDeposit)}</span></div>
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Agent fee ({(commissionRatePct*100).toFixed(1)}%) {isRenewal && <span className="ml-1 text-xs text-emerald-600">Waived</span>}<span className="block text-[11px]">Finder's fee</span></span><span className="font-medium tabular-nums">{formatNgn(commissionKobo)}</span></div>
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Legal fee</span><span className="font-medium tabular-nums">{formatNgn(legalFee)}</span></div>
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Service fee ({(serviceFeeRatePct*100).toFixed(1)}%) <span className="block text-[11px]">Non-refundable platform fee</span></span><span className="font-medium tabular-nums">{formatNgn(serviceFee)}</span></div>
                </div>
                <div className="my-4 border-t border-dashed" />
                <div className="flex items-end justify-between gap-3"><div><p className="font-semibold">{t("roomDetail.total")}</p><p className="mt-1 text-[11px] text-muted-foreground">Total due for this booking</p></div><p className="text-2xl font-bold tracking-tight tabular-nums">{formatNgn(total)}</p></div>
              </>}
            </div>
            <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 text-emerald-600" />Secure booking flow · Clear costs before confirmation</div>
          </aside>
        </div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3"><div className="min-w-0"><p className="text-[11px] text-muted-foreground">Listed rent</p><Price kobo={room.annual_rent_kobo} period={`/${(RENTAL_PERIOD_LABELS as any)[room.rental_period]?.split(" ")[0]?.toLowerCase() ?? "yr"}`} className="text-lg font-semibold" /></div><Button className="h-11 shrink-0 rounded-xl px-5" disabled={!isAvailable} onClick={()=>document.getElementById("booking-panel")?.scrollIntoView({behavior:"smooth",block:"start"})}>{isAvailable ? "Continue to booking" : "Unavailable"}</Button></div>
      </div>
    </main>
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
                className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border-2 transition-all ${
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
