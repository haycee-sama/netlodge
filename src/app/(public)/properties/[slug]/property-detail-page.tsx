"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import {
  MapPin, Building2, DoorOpen, Layers, Home, ChevronRight, Loader2,
  CheckCircle2, Heart, MessageSquare, ShieldCheck, ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/page-components";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { ReviewSection } from "@/components/shared/review-section";
import { VerificationBadge, PropertyStatusBadge, RoomStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { fetchPropertyBySlug, fetchFloors, fetchRentableUnits, type PropertyWithRelations, type FloorWithCounts, type RentableUnitWithRelations } from "@/lib/supabase/property-service";
import { UNIT_TYPE_LABELS, FACILITY_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatNgn } from "@/lib/utils/format";
import { useAuth } from "@/lib/auth/auth-context";
import { authHref } from "@/lib/auth/return-to";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n/context";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function PropertyDetailPage() {
  const params = useParams<{ slug: string }>();
  const { t } = useI18n();
  const { session } = useAuth();
  const [property, setProperty] = React.useState<PropertyWithRelations | null>(null);
  const [floors, setFloors] = React.useState<FloorWithCounts[]>([]);
  const [rooms, setRooms] = React.useState<RentableUnitWithRelations[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [activeImageIdx, setActiveImageIdx] = React.useState(0);
  const [imageOpen, setImageOpen] = React.useState(false);

  React.useEffect(() => {
    if (!params.slug) return;
    let active = true;
    setLoading(true);
    setError(null);
    setActiveImageIdx(0);

    void (async () => {
      try {
        const res = await fetchPropertyBySlug(params.slug);
        if (!active) return;
        if (res.error || !res.data) {
          setError(res.error ?? "Property not found");
          setProperty(null);
          setFloors([]);
          setRooms([]);
          return;
        }

        setProperty(res.data);
        // Fetch floors and currently available rooms in parallel. A failed
        // secondary query must not discard the verified property details.
        const [floorsRes, roomsRes] = await Promise.all([
          fetchFloors(res.data.id),
          fetchRentableUnits({ propertyId: res.data.id, status: "available" }),
        ]);
        if (!active) return;
        setFloors(floorsRes.data ?? []);
        setRooms(roomsRes.data ?? []);
      } catch (cause) {
        if (!active) return;
        setProperty(null);
        setFloors([]);
        setRooms([]);
        setError("Property details could not be loaded. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [params.slug]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex items-center justify-center py-16">
          <LoadingIndicator size="sm" label={t("propertyDetail.loading")} />
        </div>
      </div>
    );
  }

  if (error || !property) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <EmptyState
          icon={<Building2 className="h-5 w-5" aria-hidden />}
          title={t("propertyDetail.notFound.title")}
          description={t("propertyDetail.notFound.description")}
        />
      </div>
    );
  }

  const availableRooms = rooms.filter((r) => r.status === "available");
  // Calculate effective "price from" — use the property's stored value if set,
  // otherwise fall back to the minimum annual rent across available rooms.
  const priceFromKobo = property.price_from_kobo > 0
    ? property.price_from_kobo
    : (availableRooms.length > 0 ? Math.min(...availableRooms.map((r) => Number(r.annual_rent_kobo))) : 0);
  const facilities = (property.property_facilities ?? []).map((f) => f.facility);

  const allImages = (property.property_images ?? []).sort((a, b) => a.position - b.position);
  const heroMedia = allImages[activeImageIdx] ?? allImages[0];
  const heroImage = heroMedia?.public_url;
  const heroVideoUrl = (heroMedia as any)?.video_url as string | undefined;
  const heroMediaType = (heroMedia as any)?.media_type as string | undefined;

  return (
    <main className="min-h-screen bg-[linear-gradient(180deg,rgba(17,94,69,0.035)_0%,transparent_22rem)]">
      <div className="mx-auto max-w-[1440px] px-4 pb-20 pt-6 sm:px-6 lg:px-10">
        <nav aria-label={t("propertyDetail.breadcrumb")} className="mb-6 flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Link href="/" className="transition-colors hover:text-foreground">{t("propertyDetail.home")}</Link>
          <ChevronRight className="h-3 w-3" aria-hidden />
          <Link href="/properties" className="transition-colors hover:text-foreground">{t("nav.properties")}</Link>
          <ChevronRight className="h-3 w-3" aria-hidden />
          <span className="max-w-[55vw] truncate text-foreground">{property.name}</span>
        </nav>

        <section className="mb-8 rounded-[1.75rem] border border-border/70 bg-card/75 p-5 shadow-[0_24px_70px_-52px_rgba(8,38,31,.45)] backdrop-blur-sm sm:p-7">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <VerificationBadge status={property.verification_status as any} />
            <PropertyStatusBadge status={property.status as any} />
            <Badge variant="outline" className="rounded-full px-3 capitalize">{property.type.replace(/_/g, " ")}</Badge>
            <span className="ml-auto hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Verified listing details</span>
          </div>
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-3xl">
              <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl lg:text-[2.8rem]">{property.name}</h1>
              <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <span>{property.public_address_line}, {property.city}, {property.state}</span>
              </p>
            </div>
            <div className="flex items-end justify-between gap-5 md:justify-end">
              <div className="text-left md:text-right">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Rooms from</p>
                <Price minKobo={priceFromKobo} maxKobo={(property as any).price_to_kobo || priceFromKobo} fromLabel suppressFromOnRange period="/yr" className="text-2xl font-semibold sm:text-3xl" />
              </div>
              <SaveButton propertyId={property.id} />
            </div>
          </div>
        </section>

        <section aria-label="Property photo gallery" className="mb-9">
          {allImages.length > 0 ? (
            <div className="grid h-[280px] grid-cols-1 gap-2 overflow-hidden rounded-[1.75rem] sm:h-[390px] sm:grid-cols-[1.7fr_1fr] lg:h-[500px]">
              <div className="group relative min-h-0 overflow-hidden rounded-[1.35rem] bg-muted">
                {(allImages[0] as any)?.media_type === "video" && (allImages[0] as any)?.video_url ? <video src={(allImages[0] as any).video_url} poster={allImages[0].public_url ?? undefined} controls muted className="h-full w-full object-cover" aria-label={allImages[0].alt_text ?? property.name} /> : <button type="button" onClick={() => { setActiveImageIdx(0); setImageOpen(true); }} aria-label="Open property photo gallery" className="absolute inset-0 h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{allImages[0]?.public_url && <SafeImage src={allImages[0].public_url} alt={allImages[0].alt_text ?? property.name} fill priority sizes="(max-width: 640px) 100vw, 65vw" className="object-cover transition-transform duration-700 group-hover:scale-[1.025]" />}</button>}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                <span className="pointer-events-none absolute bottom-4 left-4 rounded-full border border-white/30 bg-black/35 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">Explore property photos</span>
              </div>
              <div className="hidden min-h-0 grid-cols-2 grid-rows-2 gap-2 sm:grid">
                {[1,2,3,4].map((idx) => {
                  const img = allImages[idx];
                  return (
                    <button key={img?.id ?? idx} type="button" onClick={() => { setActiveImageIdx(img ? idx : 0); setImageOpen(true); }} className="group relative min-h-0 overflow-hidden rounded-xl bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      {img?.public_url ? <SafeImage src={img.public_url} alt={img.alt_text ?? property.name} fill sizes="25vw" className="object-cover transition-transform duration-700 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-muted-foreground"><Building2 className="h-7 w-7" /></div>}
                      {idx === 4 && allImages.length > 5 && <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm font-semibold text-white">+{allImages.length - 4} photos</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="relative flex h-[260px] items-end overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/25 via-muted to-muted p-7 sm:h-[340px]">
              <div className="absolute right-10 top-8 opacity-10"><Building2 className="h-48 w-48" /></div>
              <div className="relative max-w-xl">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Your next place to call home</p>
                <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">{property.name}</h2>
                <p className="mt-2 text-sm text-muted-foreground">Property photos will appear here when the host adds them.</p>
              </div>
            </div>
          )}
          {allImages.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {allImages.map((img, idx) => (
                <button key={img.id} type="button" onClick={() => setActiveImageIdx(idx)} aria-label={t("propertyDetail.viewImage", { x: idx + 1, y: allImages.length })} aria-pressed={activeImageIdx === idx} className={cn("relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-all sm:h-16 sm:w-24", activeImageIdx === idx ? "border-primary ring-2 ring-primary/15" : "border-transparent opacity-70 hover:opacity-100")}>
                  <SafeImage src={img.public_url ?? ""} alt={img.alt_text ?? ""} fill sizes="96px" className="object-cover" />
                </button>
              ))}
              <button type="button" onClick={() => setImageOpen(true)} className="flex h-14 shrink-0 items-center rounded-lg border px-4 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted sm:h-16">View all {allImages.length} photos <ArrowUpRight className="ml-2 h-3.5 w-3.5" /></button>
            </div>
          )}
        </section>

        <Dialog open={imageOpen} onOpenChange={setImageOpen}>
          <DialogContent showCloseButton className="h-[96dvh] w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] border-0 bg-black p-2 sm:h-[94dvh] sm:w-[94vw] sm:max-w-[94vw]">
            <DialogTitle className="sr-only">{heroMedia?.alt_text ?? property.name}</DialogTitle>
            <DialogDescription className="sr-only">Full-screen property photo preview</DialogDescription>
            <div className="flex h-full min-h-0 items-center justify-center">
              {heroMediaType === "video" && heroVideoUrl ? <video src={heroVideoUrl} poster={heroImage ?? undefined} controls className="max-h-full max-w-full" /> : heroImage && <img src={heroImage} alt={heroMedia?.alt_text ?? property.name} className="max-h-full max-w-full object-contain" />}
            </div>
          </DialogContent>
        </Dialog>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] xl:gap-14">
          <div className="min-w-0 space-y-10">
            <section>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">The residence</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">A closer look</h2></div>
                <span className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">{availableRooms.length} rooms available</span>
              </div>
              <p className="max-w-3xl text-[15px] leading-7 text-muted-foreground">{property.description || "A thoughtfully located accommodation option. Explore the available rooms below to find the right fit."}</p>
              <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "Floors", value: property.total_floors, icon: Layers },
                  { label: "Total rooms", value: property.total_units, icon: DoorOpen },
                  { label: "Available", value: property.available_units, icon: Home },
                  { label: "Starting rent", value: formatNgn(priceFromKobo), icon: Building2 },
                ].map(({label,value,icon:Icon}) => <div key={label} className="rounded-2xl border border-border/70 bg-card p-4 shadow-[0_12px_35px_-30px_rgba(8,38,31,.35)]"><Icon className="mb-3 h-4 w-4 text-primary" aria-hidden /><p className="text-xl font-semibold tracking-tight">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>)}
              </div>
            </section>

            <section id="available-rooms" className="scroll-mt-24">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Choose your space</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Available rooms <span className="text-base font-normal text-muted-foreground">({availableRooms.length})</span></h2></div>
                <p className="text-xs text-muted-foreground">Every room is booked individually</p>
              </div>
              {availableRooms.length === 0 && <div className="rounded-2xl border border-dashed p-10 text-center"><DoorOpen className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-3 font-semibold">No rooms available right now</p><p className="mt-1 text-sm text-muted-foreground">Check back later for new availability at this property.</p></div>}
              {[
                ...floors,
                ...(availableRooms.some((room) => !room.floor_id) ? [{ id:"unassigned", property_id:property.id, label:"Other rooms", level:-999, description:null, default_price_kobo:null, position:999, created_at:"", updated_at:"", room_count:availableRooms.filter((room)=>!room.floor_id).length, available_count:availableRooms.filter((room)=>!room.floor_id).length }] : []),
              ].map((floor) => {
                const floorRooms = availableRooms.filter((r) => floor.id === "unassigned" ? !r.floor_id : r.floor_id === floor.id);
                if (!floorRooms.length) return null;
                return <div key={floor.id} className="mb-7">
                  <div className="mb-3 flex items-center justify-between border-b pb-2"><div className="flex items-center gap-2"><Layers className="h-4 w-4 text-primary" /><h3 className="font-semibold">{floor.label}</h3></div><span className="text-xs text-muted-foreground">{floorRooms.length} available</span></div>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {floorRooms.map((room) => {
                      const thumb = room.unit_images?.[0];
                      const imageCount = room.unit_images?.length ?? 0;
                      return <Link key={room.id} href={`/rooms/${room.id}`} className="group overflow-hidden rounded-[1.35rem] border border-border/70 bg-card transition-all duration-300 hover:-translate-y-1 hover:border-primary/35 hover:shadow-[0_24px_55px_-32px_rgba(8,38,31,.35)]">
                        <div className="relative aspect-[5/4] overflow-hidden bg-muted">
                          {thumb?.public_url ? <SafeImage src={thumb.public_url} alt={thumb.alt_text || t("propertyDetail.unitImage", { x: room.identifier })} fill sizes="(max-width: 640px) 100vw, 33vw" className="object-cover transition-transform duration-700 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center bg-gradient-to-br from-muted to-primary/10"><DoorOpen className="h-9 w-9 text-muted-foreground/50" /></div>}
                          <div className="absolute left-3 top-3"><RoomStatusBadge status={room.status as any} /></div>
                          {imageCount > 1 && <span className="absolute bottom-3 right-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">{imageCount} photos</span>}
                          <span className="absolute bottom-3 left-3 rounded-full bg-background/90 px-2.5 py-1 text-[11px] font-semibold text-foreground backdrop-blur">{(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type}</span>
                        </div>
                        <div className="p-4">
                          <div className="flex items-start justify-between gap-2"><div><h4 className="font-semibold tracking-tight">{room.identifier}</h4><p className="mt-1 text-xs text-muted-foreground">Capacity {room.capacity}{room.bedrooms ? ` · ${room.bedrooms} bedroom` : ""}{room.bathrooms ? ` · ${room.bathrooms} bathroom` : ""}</p></div><Price kobo={room.annual_rent_kobo} compact period="/yr" className="shrink-0 text-right" /></div>
                          <div className="mt-4 flex items-center justify-between border-t pt-3"><span className="text-xs font-medium text-primary">Explore this room</span><span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary transition-all group-hover:bg-primary group-hover:text-primary-foreground"><ArrowUpRight className="h-4 w-4" /></span></div>
                        </div>
                      </Link>;
                    })}
                  </div>
                </div>;
              })}
            </section>

            <section>
              <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Shared spaces</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Property facilities</h2><p className="mt-1 text-sm text-muted-foreground">{t("propertyDetail.buildingWideFacilities")}</p></div>
              {facilities.length ? <div className="grid gap-2 sm:grid-cols-2">{facilities.map((f) => <div key={f} className="flex items-center gap-3 rounded-xl border bg-card p-3.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"><CheckCircle2 className="h-4 w-4" /></span><span className="text-sm font-medium">{FACILITY_LABELS[f] ?? f.replace(/_/g, " ")}</span></div>)}</div> : <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">No building-wide facilities have been listed yet.</p>}
            </section>

            {property.id && property.landlord_id && <section><ReviewSection propertyId={property.id} studentProfileId={session?.role === "student" ? session.userId : null} /></section>}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
              <div className="bg-primary/[0.06] p-5"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Make your move</p><p className="mt-2 text-2xl font-semibold tracking-tight">Find your room here.</p><p className="mt-1 text-sm text-muted-foreground">Compare real room options and choose the one that works for you.</p></div>
              <div className="space-y-4 p-5">
                <div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Starting from</span><Price kobo={priceFromKobo} fromLabel period="/yr" className="text-xl font-semibold" /></div>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Available rooms</span><span className="font-semibold">{availableRooms.length}</span></div>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Total floors</span><span className="font-semibold">{property.total_floors}</span></div>
                <Button asChild className="w-full" disabled={availableRooms.length === 0}><a href="#available-rooms">Explore available rooms <ChevronRight className="ml-2 h-4 w-4" /></a></Button>
                <div className="flex items-start gap-2 border-t pt-4 text-xs leading-5 text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />Your exact room address is shared after booking confirmation.</div>
                <ContactLandlordButton landlordId={property.landlord_id || "auto-resolve"} propertyId={property.id} propertySlug={property.slug} />
              </div>
            </div>
            <div className="rounded-2xl border p-4"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Book with confidence</div><p className="mt-2 text-xs leading-5 text-muted-foreground">Review the room photos, facilities, availability and full payment breakdown before you commit.</p></div>
          </aside>
        </div>
      </div>
    </main>
  );
}

// Contact landlord button — creates a conversation via the secure API
// and navigates to messaging. Phase 5 fix: uses POST /api/v1/student/conversations
// (which calls the create_conversation RPC) instead of a direct Supabase
// insert that used the wrong student_id (auth.users.id instead of profiles.id).
function ContactLandlordButton({ propertyId, propertySlug }: { landlordId: string; propertyId: string; propertySlug: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const [loading, setLoading] = React.useState(false);

  async function handleContact() {
    if (!session) {
      router.push(authHref("/login", `/properties/${propertySlug}`));
      return;
    }
    if (session.role !== "student") {
      const { toast } = await import("sonner");
      toast.error("Only students can start conversations");
      return;
    }
    setLoading(true);
    try {
      // Use the secure API endpoint which calls the create_conversation RPC.
      // The RPC resolves the student_id from self_profile_id(), finds the
      // property's primary owner, and reuses existing conversations.
      const res = await fetch("/api/v1/student/conversations", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          property_id: propertyId,
          subject: "Property inquiry",
        }),
      });
      const json = (await res.json().catch(() => null)) as { data?: { conversation_id: string }; error?: { message?: string } } | null;
      if (!res.ok || !json?.data?.conversation_id) {
        throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
      }
      router.push(`/student/messages?conversation=${json.data.conversation_id}`);
    } catch (e) {
      const { toast } = await import("sonner");
      toast.error(t("propertyDetail.couldNotStartConversation"), {
        description: t("common.retry"),
      });
    } finally {
      setLoading(false);
    }
  }

  if (!session || session.role !== "student") return null;

  return (
    <Button size="sm" variant="outline" onClick={handleContact} disabled={loading}>
      {loading ? (
        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
      ) : (
        <MessageSquare className="mr-2 h-3.5 w-3.5" aria-hidden />
      )}
      {t("propertyDetail.contactLandlord")}
    </Button>
  );
}

function SaveButton({ propertyId }: { propertyId: string }) {
  const { session } = useAuth();
  const router = useRouter();
  const { t } = useI18n();
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const isSupabaseAuth = session?.authenticated === true;
  const isStudent = session?.role === "student";

  // Phase 1 fix: query the favourites API (not a non-existent `saved_properties` table).
  React.useEffect(() => {
    if (!isSupabaseAuth || !isStudent) { setLoading(false); return; }
    fetch("/api/v1/student/favourites?per_page=50", { credentials: "include" })
      .then((r) => r.json().catch(() => null))
      .then((json: { data?: Array<{ id: string; property_id: string }> } | null) => {
        const match = json?.data?.find((f) => f.property_id === propertyId);
        setSavedId(match?.id ?? null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [propertyId, isSupabaseAuth, isStudent]);

  async function toggle() {
    if (!isSupabaseAuth) {
      router.push(authHref("/register", window.location.pathname));
      return;
    }
    if (!isStudent) {
      toast.error("Only students can save properties");
      return;
    }
    setLoading(true);
    try {
      if (savedId) {
        // Unsave via DELETE endpoint.
        const res = await fetch(`/api/v1/student/favourites/${savedId}`, {
          method: "DELETE", credentials: "include",
        });
        if (!res.ok && res.status !== 204) {
          const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
          throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
        }
        setSavedId(null);
        toast.success(t("propertyDetail.removedFromSaved"));
      } else {
        // Save via POST endpoint.
        const res = await fetch("/api/v1/student/favourites", {
          method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ property_id: propertyId }),
        });
        if (res.status === 409) {
          toast.success(t("propertyDetail.saved"));
          // Refresh to capture the existing favourite id.
          const listRes = await fetch("/api/v1/student/favourites?per_page=50", { credentials: "include" });
          const listJson = (await listRes.json().catch(() => null)) as { data?: Array<{ id: string; property_id: string }> } | null;
          const match = listJson?.data?.find((f) => f.property_id === propertyId);
          setSavedId(match?.id ?? null);
        } else if (!res.ok) {
          const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
          throw new Error(j?.error?.message ?? `HTTP ${res.status}`);
        } else {
          const j = (await res.json().catch(()=>null)) as { data?: { id: string } } | null;
          setSavedId(j?.data?.id ?? null);
          toast.success(t("propertyDetail.saved"));
        }
      }
    } catch (e) {
      toast.error(t("propertyDetail.couldNotUpdateSaved"), { description: t("common.retry") });
    } finally {
      setLoading(false);
    }
  }

  const saved = savedId !== null;

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={loading}
      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${
        saved
          ? "border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10"
          : "border-border bg-background text-foreground hover:bg-muted"
      }`}
      aria-label={saved ? t("propertyDetail.saved") : t("propertyDetail.save")}
    >
      <Heart className={`h-4 w-4 ${saved ? "fill-current" : ""}`} aria-hidden />
      {loading ? "…" : saved ? t("propertyDetail.saved") : t("propertyDetail.save")}
    </button>
  );
}
