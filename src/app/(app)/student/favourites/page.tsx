"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Heart, MapPin, DoorOpen, Trash2, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SafeImage } from "@/components/shared/safe-image";
import { Price } from "@/components/shared/price";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";
import { buildCloudinaryUrl } from "@/lib/cloudinary/url";

interface FavouriteProperty {
  id: string;
  name: string;
  slug: string;
  property_type: string;
  status: string;
  address: string;
  price_from_kobo: number;
  price_to_kobo: number;
  total_units: number;
  available_units: number;
  universities?: { name: string; short_name: string } | null;
  cities?: { name: string } | null;
  states?: { name: string } | null;
  property_images?: Array<{
    id: string;
    cloudinary_public_id: string | null;
    storage_path: string | null;
    display_order: number;
    is_cover: boolean;
    format: string | null;
  }> | null;
  property_facilities?: Array<{ facility: string }> | null;
}
interface Favourite {
  id: string;
  property_id: string;
  created_at: string;
  property: FavouriteProperty | null;
  unavailable: boolean;
}

export default function StudentFavouritesPage() {
  const [favs, setFavs] = React.useState<Favourite[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [removingId, setRemovingId] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch("/api/v1/student/favourites?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: Favourite[]; error?: { message?: string } } | null;
        if (!res.ok) { if (active) setError(json?.error?.message ?? `HTTP ${res.status}`); }
        else if (active && Array.isArray(json?.data)) setFavs(json.data);
        else if (active) setError("Saved properties returned an unexpected response. Please try again.");
      } catch { if (active) setError("Network error"); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [reloadKey]);

  async function remove(id: string) {
    setRemovingId(id);
    try {
      const res = await fetch(`/api/v1/student/favourites/${id}`, { method: "DELETE", credentials: "include" });
      if (res.ok || res.status === 204) {
        setFavs(prev => prev.filter(f => f.id !== id));
        toast.success("Removed from favourites");
      } else {
        toast.error("Could not remove");
      }
    } catch {
      toast.error("Network error");
    }
    setRemovingId(null);
  }

  if (loading && favs.length === 0) return <WorkspaceLoadingScreen fullPage={false} message="Loading saved properties" />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Favourites" title="Saved properties" description="Properties you've saved for later." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
      {error && favs.length === 0 ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : favs.length === 0 ? (
        <EmptyState
          icon={<Heart className="h-5 w-5" aria-hidden />}
          title="No favourites yet"
          description="Save properties you like by clicking the heart icon on any listing."
          action={<Button asChild variant="outline"><Link href="/properties">Browse properties</Link></Button>}
        />
      ) : (
        <>
        {(loading || error) && <div role={error ? "alert" : "status"} className="mb-3 flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden />}{error ? `Showing the last successful saved properties. ${error}` : "Refreshing saved properties…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : null}</div>}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {favs.map(f => {
            if (!f.property || f.unavailable) {
              return (
                <Card key={f.id} className="overflow-hidden p-0 opacity-60">
                  <CardContent className="space-y-3 p-4">
                    <p className="text-sm font-medium">Property no longer available</p>
                    <p className="text-xs text-muted-foreground">This property may have been removed or unpublished.</p>
                    <Button size="sm" variant="ghost" onClick={() => remove(f.id)} disabled={removingId === f.id}>
                      {removingId === f.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />} Remove
                    </Button>
                  </CardContent>
                </Card>
              );
            }
            const p = f.property;
            if (!p.slug) {
              return <Card key={f.id}><CardContent className="space-y-2 p-4"><p className="text-sm font-medium">{p.name || "Saved property"}</p><p className="text-xs text-muted-foreground">This listing is missing its public address and cannot be opened.</p><Button size="sm" variant="ghost" onClick={() => remove(f.id)} disabled={removingId === f.id}>Remove saved property</Button></CardContent></Card>;
            }
            const coverImg = (p.property_images ?? []).sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))[0];
            const coverUrl = coverImg?.cloudinary_public_id
              ? buildCloudinaryUrl(coverImg.cloudinary_public_id)
              : (coverImg?.storage_path && /^https?:\/\//.test(coverImg.storage_path) ? coverImg.storage_path : null);
            return (
              <Card key={f.id} className="group overflow-hidden p-0 transition-all hover:shadow-lg">
                <Link href={`/properties/${p.slug}`} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                    {coverUrl ? (
                      <SafeImage src={coverUrl} alt={p.name || "Property image"} fill sizes="(max-width: 640px) 100vw, 33vw" className="object-cover transition-transform duration-500 group-hover:scale-105" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-muted-foreground"><DoorOpen className="h-8 w-8" aria-hidden /></div>
                    )}
                    {p.available_units > 0 && (
                      <Badge className="absolute left-3 top-3 bg-background/90 text-foreground">{Number(p.available_units) || 0} available</Badge>
                    )}
                  </div>
                </Link>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/properties/${p.slug}`} className="font-display text-base font-semibold leading-tight tracking-tight hover:text-primary hover:underline">
                      {p.name || "Property details unavailable"}
                    </Link>
                    <Price minKobo={p.price_from_kobo} maxKobo={p.price_to_kobo || p.price_from_kobo} compact fromLabel suppressFromOnRange period="/yr" className="shrink-0" />
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5" aria-hidden />
                    {p.address}
                    {p.universities?.name && <span className="text-muted-foreground/70">· {p.universities.name}</span>}
                  </p>
                  {(p.property_facilities ?? []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(p.property_facilities ?? []).slice(0, 3).map(fac => (
                        <Badge key={fac.facility} variant="secondary" className="font-normal capitalize">{fac.facility.replace(/_/g, " ")}</Badge>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-muted-foreground">{p.total_units} {p.total_units === 1 ? "unit" : "units"}</span>
                    <Button size="sm" variant="ghost" onClick={() => remove(f.id)} disabled={removingId === f.id} className="text-destructive hover:text-destructive">
                      {removingId === f.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />} Remove
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}
