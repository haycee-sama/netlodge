"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Plus, DoorOpen, Loader2, Building2, Eye, Pencil, Layers, Tag, Lock } from "lucide-react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { RoomStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { fetchRooms } from "@/lib/supabase/landlord-service";
import { createClient } from "@/lib/supabase/client";
import { formatNgn } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const UNIT_TYPE_LABELS: Record<string, string> = {
  self_contain: "Self-contain",
  single_room: "Single room",
  shared_room: "Shared room",
  bed_space: "Bed space",
  apartment: "Apartment",
  studio: "Studio",
};

export default function PropertyRoomsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const [rooms, setRooms] = React.useState<any[]>([]);
  const [property, setProperty] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sort, setSort] = React.useState<"identifier" | "price" | "status">("identifier");
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth || !params.id) { setLoading(false); return; }
    Promise.all([
      fetchRooms(params.id),
      createClient().from("properties").select("name, status, verification_status, structure_locked, total_units, available_units, occupied_units").eq("id", params.id).single(),
    ]).then(([roomsRes, propRes]) => {
      if (roomsRes.error) setError(roomsRes.error);
      else setRooms(roomsRes.data ?? []);
      if (propRes.data) setProperty(propRes.data);
      setLoading(false);
    });
  }, [isSupabaseAuth, params.id]);

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader eyebrow="Rooms" title="Room management" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in to manage rooms.</CardContent></Card>
      </div>
    );
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const available = rooms.filter(r => r.status === "available").length;
  const occupied = rooms.filter(r => r.status === "occupied").length;
  const avgRent = rooms.length > 0 ? Math.round(rooms.reduce((s, r) => s + (r.annual_rent_kobo ?? 0), 0) / rooms.length) : 0;
  const locked = property?.structure_locked ?? false;

  const sortedRooms = [...rooms].sort((a, b) => {
    if (sort === "price") return (a.annual_rent_kobo ?? 0) - (b.annual_rent_kobo ?? 0);
    if (sort === "status") return (a.status ?? "").localeCompare(b.status ?? "");
    return (a.identifier ?? "").localeCompare(b.identifier ?? "");
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Button asChild variant="ghost" size="sm"><Link href="/landlord/properties"><ArrowLeft className="mr-2 h-4 w-4" /> Back to properties</Link></Button>

      <PageHeader
        eyebrow={property?.name ?? "Property"}
        title="Rooms & units"
        description="Create and manage rentable units for this property."
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm"><Link href={`/landlord/properties/${params.id}/floors`}><Layers className="mr-2 h-4 w-4" /> Floors</Link></Button>
            <Button asChild variant="outline" size="sm"><Link href={`/landlord/properties/${params.id}/edit`}><Pencil className="mr-2 h-4 w-4" /> Edit property</Link></Button>
            <Button size="sm" disabled={locked} onClick={() => router.push(`/landlord/rooms/new?propertyId=${params.id}`)}><Plus className="mr-2 h-4 w-4" /> Add room</Button>
          </div>
        }
      />

      {/* Lock warning */}
      {locked && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
          <Lock className="h-4 w-4 shrink-0" />
          <span>Structure is locked. Rooms and floors cannot be added or removed.</span>
        </div>
      )}

      {error && (
        <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      )}

      {/* Mini-analysis */}
      {rooms.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-muted/50 p-3 text-center">
            <p className="text-2xl font-bold">{rooms.length}</p>
            <p className="text-xs text-muted-foreground">Total rooms</p>
          </div>
          <div className="rounded-lg bg-success/10 p-3 text-center">
            <p className="text-2xl font-bold text-success">{available}</p>
            <p className="text-xs text-muted-foreground">Available</p>
          </div>
          <div className="rounded-lg bg-info/10 p-3 text-center">
            <p className="text-2xl font-bold text-info">{occupied}</p>
            <p className="text-xs text-muted-foreground">Occupied</p>
          </div>
          <div className="rounded-lg bg-primary/10 p-3 text-center">
            <p className="text-2xl font-bold text-primary">{formatNgn(avgRent)}</p>
            <p className="text-xs text-muted-foreground">Avg rent/yr</p>
          </div>
        </div>
      )}

      {/* Sort + add */}
      {rooms.length > 0 && (
        <div className="flex items-center justify-between">
          <Select value={sort} onValueChange={(v) => setSort(v as any)}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="identifier">Sort: Name</SelectItem>
              <SelectItem value="price">Sort: Price</SelectItem>
              <SelectItem value="status">Sort: Status</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {rooms.length === 0 ? (
        <EmptyState
          icon={<DoorOpen className="h-5 w-5" aria-hidden />}
          title="No rooms yet"
          description="Add rentable units to this property so students can browse and book."
          action={!locked && <Button onClick={() => router.push(`/landlord/rooms/new?propertyId=${params.id}`)}><Plus className="mr-2 h-4 w-4" /> Add first room</Button>}
        />
      ) : (
        /* Room cards grid */
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sortedRooms.map((r) => (
            <Card key={r.id} className="group overflow-hidden p-0 transition-all hover:shadow-lg hover:-translate-y-0.5">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-semibold leading-tight">Unit {r.identifier}</p>
                    <p className="text-xs text-muted-foreground">{UNIT_TYPE_LABELS[r.unit_type] ?? r.unit_type}</p>
                  </div>
                  <RoomStatusBadge status={r.status} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-md bg-muted/40 p-1.5">
                    <p className="font-semibold">{r.bedrooms ?? 0}</p>
                    <p className="text-muted-foreground">Bed</p>
                  </div>
                  <div className="rounded-md bg-muted/40 p-1.5">
                    <p className="font-semibold">{r.bathrooms ?? 0}</p>
                    <p className="text-muted-foreground">Bath</p>
                  </div>
                  <div className="rounded-md bg-muted/40 p-1.5">
                    <p className="font-semibold">{r.capacity ?? 1}</p>
                    <p className="text-muted-foreground">Guests</p>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t pt-2">
                  <Price kobo={r.annual_rent_kobo} period="/yr" />
                </div>
              </CardContent>

              <CardFooter className="flex gap-2 p-4 pt-0">
                <Button asChild variant="default" size="sm" className="flex-1">
                  <Link href={`/landlord/rooms/${r.id}`}><Eye className="mr-1.5 h-3.5 w-3.5" /> View</Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="flex-1">
                  <Link href={`/landlord/rooms/${r.id}/edit`}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
