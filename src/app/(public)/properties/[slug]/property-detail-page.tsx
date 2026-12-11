"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import {
  MapPin, Building2, DoorOpen, Layers, Home, Loader2, ChevronRight,
  CheckCircle2, Info, Heart, MessageSquare,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, EmptyState, StatCard } from "@/components/shared/page-components";
import { ReviewSection } from "@/components/shared/review-section";
import { VerificationBadge, PropertyStatusBadge, RoomStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { fetchPropertyBySlug, fetchFloors, fetchRentableUnits, type PropertyWithRelations, type FloorWithCounts, type RentableUnitWithRelations } from "@/lib/supabase/property-service";
import { UNIT_TYPE_LABELS, RENTAL_PERIOD_LABELS, FACILITY_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatNgn } from "@/lib/utils/format";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n/context";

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

  React.useEffect(() => {
    if (!params.slug) return;
    setLoading(true);
    fetchPropertyBySlug(params.slug).then(async (res) => {
      if (res.error || !res.data) {
        setError(res.error ?? "Property not found");
        setLoading(false);
        return;
      }
      setProperty(res.data);
      // Fetch floors and rooms in parallel
      const [floorsRes, roomsRes] = await Promise.all([
        fetchFloors(res.data.id),
        fetchRentableUnits({ propertyId: res.data.id, status: "available" }),
      ]);
      if (floorsRes.data) setFloors(floorsRes.data);
      if (roomsRes.data) setRooms(roomsRes.data);
      setLoading(false);
    });
  }, [params.slug]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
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
          description={error ?? t("propertyDetail.notFound.description")}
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
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Hero media banner with text overlay (supports image + video) */}
      {heroImage && (
        <div className="relative mb-6 aspect-[4/3] w-full overflow-hidden rounded-2xl border border-border sm:aspect-[21/9]">
          {heroMediaType === "video" && heroVideoUrl ? (
            <video
              src={heroVideoUrl}
              poster={heroImage}
              controls
              autoPlay
              muted
              loop
              className="absolute inset-0 h-full w-full object-cover"
              aria-label={heroMedia?.alt_text ?? property.name}
            />
          ) : (
            <img
              src={heroImage}
              alt={heroMedia?.alt_text ?? property.name}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          {/* Gradient overlay for text readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          {/* Text overlay at bottom */}
          <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <VerificationBadge status={property.verification_status as any} />
              <Badge variant="outline" className="capitalize border-white/30 bg-white/10 text-white backdrop-blur-sm">{property.type.replace(/_/g, " ")}</Badge>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              {property.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-white/90">
              <span className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4" aria-hidden />
                {property.public_address_line}, {property.city}, {property.state}
              </span>
              <Price kobo={property.price_from_kobo} fromLabel period="/yr" className="text-lg text-white" />
            </div>
          </div>
        </div>
      )}

      {/* If no hero image, show the header without overlay */}
      {!heroImage && (
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <VerificationBadge status={property.verification_status as any} />
              <PropertyStatusBadge status={property.status as any} />
              <Badge variant="outline" className="capitalize">{property.type.replace(/_/g, " ")}</Badge>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{property.name}</h1>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4" aria-hidden />
              {property.public_address_line}, {property.city}, {property.state}
            </p>
          </div>
        </div>
      )}

      {/* Breadcrumb */}
      <nav aria-label={t("propertyDetail.breadcrumb")} className="mb-4 flex items-center gap-1 text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground hover:underline">{t("propertyDetail.home")}</Link>
        <ChevronRight className="h-3 w-3" aria-hidden />
        <Link href="/properties" className="hover:text-foreground hover:underline">{t("nav.properties")}</Link>
        <ChevronRight className="h-3 w-3" aria-hidden />
        <span className="truncate text-foreground">{property.name}</span>
      </nav>

      {/* Gallery thumbnails (if multiple images) — clickable to swap hero */}
      {allImages.length > 1 && (
        <div className="mb-6 flex gap-2 overflow-x-auto pb-2">
          {allImages.map((img, idx) => (
            <button
              key={img.id}
              onClick={() => setActiveImageIdx(idx)}
              className={cn(
                "relative h-20 w-32 shrink-0 overflow-hidden rounded-lg border-2 transition-all",
                activeImageIdx === idx
                  ? "border-primary ring-2 ring-primary/20"
                  : "border-border hover:border-primary/40",
              )}
              aria-label={`View image ${idx + 1} of ${allImages.length}`}
              aria-pressed={activeImageIdx === idx}
            >
              <SafeImage
                src={img.public_url ?? ""}
                alt={img.alt_text ?? ""}
                fill
                sizes="128px"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {/* Stats row */}
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <Price
            minKobo={property.price_from_kobo}
            maxKobo={(property as any).price_to_kobo || property.price_from_kobo}
            fromLabel
            suppressFromOnRange
            period="/yr"
            className="text-2xl"
          />
          <p className="text-xs text-muted-foreground">
            {availableRooms.length} of {rooms.length} units available
          </p>
          <SaveButton propertyId={property.id} />
        </div>
      </div>

      {/* Description */}
      <div className="mt-6">
        <p className="text-pretty text-foreground/90">{property.description}</p>
      </div>

      {/* Stats */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t("propertyDetail.floors")} value={property.total_floors} icon={<Layers className="h-4 w-4" aria-hidden />} />
        <StatCard label={t("propertyDetail.totalUnits")} value={property.total_units} icon={<DoorOpen className="h-4 w-4" aria-hidden />} />
        <StatCard label={t("propertyDetail.availableUnits")} value={property.available_units} icon={<Home className="h-4 w-4" aria-hidden />} />
        <StatCard label={t("propertyDetail.priceFrom")} value={formatNgn(priceFromKobo)} icon={<Building2 className="h-4 w-4" aria-hidden />} />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="rooms" className="mt-8">
        <TabsList>
          <TabsTrigger value="rooms">{t("propertyDetail.availableRooms")} ({availableRooms.length})</TabsTrigger>
          <TabsTrigger value="facilities">{t("propertyDetail.facilities")} ({facilities.length})</TabsTrigger>
        </TabsList>

        {/* Rooms */}
        <TabsContent value="rooms" className="space-y-6">
          <p className="text-sm text-muted-foreground">
            {t("propertyDetail.eachUnitBookable")}
          </p>
          {[
            ...floors,
            ...(availableRooms.some((room) => !room.floor_id) ? [{
              id: "unassigned",
              property_id: property.id,
              label: "Other rooms",
              level: -999,
              description: null,
              default_price_kobo: null,
              position: 999,
              created_at: "",
              updated_at: "",
              room_count: availableRooms.filter((room) => !room.floor_id).length,
              available_count: availableRooms.filter((room) => !room.floor_id).length,
            }] : []),
          ].map((floor) => {
            const floorRooms = rooms.filter((r) => floor.id === "unassigned" ? !r.floor_id : r.floor_id === floor.id);
            if (floorRooms.length === 0) return null;
            return (
              <div key={floor.id} className="space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <p className="text-sm font-semibold">{floor.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {floor.available_count} available · {floor.room_count} total
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {floorRooms.map((room) => {
                    const thumb = room.unit_images?.[0];
                    const imageCount = room.unit_images?.length ?? 0;
                    return (
                      <Link
                        key={room.id}
                        href={`/rooms/${room.id}`}
                        className="group overflow-hidden rounded-xl border border-border bg-card transition-all hover:shadow-lg hover:-translate-y-0.5"
                      >
                        {/* Room image thumbnail */}
                        <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                          {thumb?.public_url ? (
                            <SafeImage
                              src={thumb.public_url}
                              alt={thumb.alt_text || `Unit ${room.identifier}`}
                              fill
                              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                              className="object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-muted-foreground">
                              <DoorOpen className="h-8 w-8" aria-hidden />
                            </div>
                          )}
                          {/* Status badge */}
                          <div className="absolute left-2 top-2">
                            <RoomStatusBadge status={room.status as any} />
                          </div>
                          {/* Image count badge */}
                          {imageCount > 1 && (
                            <div className="absolute bottom-2 right-2 rounded-md bg-background/90 px-2 py-0.5 text-xs font-medium text-foreground backdrop-blur-sm">
                              {imageCount} photos
                            </div>
                          )}
                        </div>
                        {/* Room details */}
                        <div className="space-y-1.5 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium">{room.identifier}</p>
                            <Price kobo={room.annual_rent_kobo} compact period="/yr" className="shrink-0" />
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type} · sleeps {room.capacity}
                            {room.bedrooms ? ` · ${room.bedrooms}br` : ""}
                            {room.bathrooms ? ` · ${room.bathrooms}ba` : ""}
                            {room.has_balcony && " · balcony"}
                          </p>
                          {room.furnishing !== "unfurnished" && (
                            <p className="text-xs text-muted-foreground capitalize">
                              {room.furnishing.replace(/_/g, " ")}
                            </p>
                          )}
                          <div className="pt-1">
                            <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                              View & book
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Rooms not assigned to any floor */}
          {(() => {
            const unassignedRooms = availableRooms.filter((r) => !r.floor_id || !floors.some((f) => f.id === r.floor_id));
            if (unassignedRooms.length === 0) return null;
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <p className="text-sm font-semibold">Rooms</p>
                  <p className="text-xs text-muted-foreground">
                    {unassignedRooms.length} available
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {unassignedRooms.map((room) => {
                    const thumb = room.unit_images?.[0];
                    const imageCount = room.unit_images?.length ?? 0;
                    return (
                      <Link
                        key={room.id}
                        href={`/rooms/${room.id}`}
                        className="group overflow-hidden rounded-xl border border-border bg-card transition-all hover:shadow-lg hover:-translate-y-0.5"
                      >
                        <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                          {thumb?.public_url ? (
                            <SafeImage
                              src={thumb.public_url}
                              alt={thumb.alt_text || `Unit ${room.identifier}`}
                              fill
                              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                              className="object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-muted-foreground">
                              <DoorOpen className="h-8 w-8" aria-hidden />
                            </div>
                          )}
                          <div className="absolute left-2 top-2">
                            <RoomStatusBadge status={room.status as any} />
                          </div>
                          {imageCount > 1 && (
                            <div className="absolute bottom-2 right-2 rounded-md bg-background/90 px-2 py-0.5 text-xs font-medium text-foreground backdrop-blur-sm">
                              {imageCount} photos
                            </div>
                          )}
                        </div>
                        <div className="space-y-1 p-3">
                          <p className="font-medium">{room.identifier}</p>
                          <p className="text-xs text-muted-foreground">
                            {(UNIT_TYPE_LABELS as any)[room.unit_type] ?? room.unit_type} · sleeps {room.capacity}
                            {room.bedrooms ? ` · ${room.bedrooms}br` : ""}
                            {room.bathrooms ? ` · ${room.bathrooms}ba` : ""}
                          </p>
                          <p className="text-sm font-semibold text-primary">
                            {formatNgn(room.annual_rent_kobo)}<span className="text-xs font-normal text-muted-foreground"> /yr</span>
                          </p>
                          <div className="pt-1">
                            <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
                              View & book
                            </span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </TabsContent>

        {/* Facilities */}
        <TabsContent value="facilities" className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("propertyDetail.buildingWideFacilities")}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {facilities.map((f) => (
              <div key={f} className="flex items-center gap-2 rounded-lg border border-border bg-card p-3">
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                <span className="text-sm">{FACILITY_LABELS[f] ?? f.replace(/_/g, " ")}</span>
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Reviews */}
      {property.id && property.landlord_id && (
        <div className="mt-6">
          <ReviewSection
            propertyId={property.id}
            studentProfileId={session?.role === "student" ? session.userId : null}
          />
        </div>
      )}

      {/* Verification info */}
      <Card className="mt-6">
        <CardContent className="flex items-center justify-between gap-2 p-4 text-sm">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
            <span className="text-muted-foreground">
              {t("propertyDetail.addressSharedAfterBooking")}
            </span>
          </div>
          {/* Phase 5: always show contact button for students — the API
              resolves the landlord from the property_id. Previously this
              was gated on property.landlord_id which is always "" (never
              exposed publicly for security). */}
          <ContactLandlordButton
            landlordId={property.landlord_id || "auto-resolve"}
            propertyId={property.id}
            propertySlug={property.slug}
          />
        </CardContent>
      </Card>
    </div>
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
      router.push(`/login?redirect=/properties/${propertySlug}`);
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
        description: e instanceof Error ? e.message : t("common.retry"),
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
      router.push(`/register?redirect=${window.location.pathname}`);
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
      toast.error(t("propertyDetail.couldNotUpdateSaved"), { description: e instanceof Error ? e.message : "" });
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
