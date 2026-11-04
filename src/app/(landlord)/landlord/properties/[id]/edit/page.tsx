"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowLeft, Save, Loader2, Building2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { fetchLandlordProperty, updateProperty } from "@/lib/supabase/landlord-service";
import { fetchUniversities, fetchNeighbourhoods } from "@/lib/supabase/property-service";
import { toast } from "sonner";
import { invalidateCache, CACHE_TAGS } from "@/lib/cache/invalidate-client";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { ImageUploadField, type UploadedFile } from "@/components/shared/image-upload-field";
import { createClient } from "@/lib/supabase/client";

// Dynamically import Leaflet components (SSR-safe)
const MapContainer = dynamic(() => import("react-leaflet").then((m: any) => m.MapContainer), { ssr: false }) as any;
const TileLayer = dynamic(() => import("react-leaflet").then((m: any) => m.TileLayer), { ssr: false }) as any;
const Marker = dynamic(() => import("react-leaflet").then((m: any) => m.Marker), { ssr: false }) as any;
const Popup = dynamic(() => import("react-leaflet").then((m: any) => m.Popup), { ssr: false }) as any;

// Leaflet L object — loaded client-side only
let L: any;
if (typeof window !== "undefined") {
  L = require("leaflet");
}

const markerIcon = typeof window !== "undefined" && L ? L.divIcon({
  html: `<div style="background:#107a57;color:#fff;border-radius:50% 50% 50% 0;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,0.3);">📍</div>`,
  className: "netlodge-marker",
  iconSize: [28, 28],
  iconAnchor: [14, 28],
  popupAnchor: [0, -28],
}) : null;

function MapClickHandler({ onSetPosition }: { onSetPosition: (lat: number, lng: number) => void }) {
  // useMapEvents is a hook, not a component — import it directly
  const { useMapEvents: useME } = require("react-leaflet");
  if (!useME) return null;
  useME({
    click(e: any) { onSetPosition(e.latlng.lat, e.latlng.lng); },
  });
  return null;
}

const PROPERTY_TYPES = [
  { value: "hostel_block", label: "Hostel block" },
  { value: "apartment_building", label: "Apartment building" },
  { value: "terrace_house", label: "Terrace house" },
  { value: "detached_house", label: "Detached house" },
  { value: "self_contain_block", label: "Self-contain block" },
  { value: "shared_house", label: "Shared house" },
];

export default function EditPropertyPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;

  const [property, setProperty] = React.useState<any>(null);
  const [universities, setUniversities] = React.useState<any[]>([]);
  const [neighbourhoods, setNeighbourhoods] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Form state
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [type, setType] = React.useState("hostel_block");
  const [city, setCity] = React.useState("Lagos");
  const [state, setState] = React.useState("Lagos");
  const [universityId, setUniversityId] = React.useState("");
  const [neighbourhoodId, setNeighbourhoodId] = React.useState("");
  const [publicAddress, setPublicAddress] = React.useState("");
  const [privateAddress, setPrivateAddress] = React.useState("");
  const [latitude, setLatitude] = React.useState<number | null>(null);
  const [longitude, setLongitude] = React.useState<number | null>(null);
  const [images, setImages] = React.useState<UploadedFile[]>([]);

  React.useEffect(() => {
    if (!isSupabaseAuth || !params.id) { setLoading(false); return; }
    Promise.all([
      fetchLandlordProperty(params.id),
      fetchUniversities(),
    ]).then(async ([propRes, uniRes]) => {
      if (propRes.error || !propRes.data) {
        setError(propRes.error ?? "Property not found");
        setLoading(false);
        return;
      }
      const p = propRes.data;
      setProperty(p);
      setName(p.name ?? "");
      setDescription(p.description ?? "");
      setType(p.type ?? "hostel_block");
      setCity(p.city ?? "Lagos");
      setState(p.state ?? "Lagos");
      setUniversityId(p.university_id ?? "none");
      setNeighbourhoodId(p.neighbourhood_id ?? "none");
      setPublicAddress(p.public_address_line ?? "");
      setPrivateAddress(p.private_address_line ?? "");
      setLatitude(p.latitude ?? null);
      setLongitude(p.longitude ?? null);
      // Load existing property images
      if (p.property_images) {
        setImages(p.property_images.map((img: any) => ({
          path: img.storage_path,
          publicUrl: img.public_url,
          alt_text: img.alt_text,
        })));
      }

      if (uniRes.data) setUniversities(uniRes.data);
      if (p.university_id) {
        const nRes = await fetchNeighbourhoods(p.university_id);
        if (nRes.data) setNeighbourhoods(nRes.data);
      }
      setLoading(false);
    });
  }, [isSupabaseAuth, params.id]);

  React.useEffect(() => {
    if (universityId) {
      fetchNeighbourhoods(universityId).then((res) => {
        if (res.data) setNeighbourhoods(res.data);
      });
    } else {
      setNeighbourhoods([]);
      setNeighbourhoodId("");
    }
  }, [universityId]);

  async function handleSave() {
    if (!property) return;
    if (name.trim().length < 3) { toast.error("Property name must be at least 3 characters"); return; }
    if (!publicAddress.trim()) { toast.error("Public address is required"); return; }
    if (!privateAddress.trim()) { toast.error("Private address is required"); return; }

    setSaving(true);
    const result = await updateProperty(property.id, {
      name: name.trim(),
      description: description.trim(),
      type,
      city: city.trim(),
      state: state.trim(),
      universityId: universityId === "none" ? undefined : universityId || undefined,
      neighbourhoodId: neighbourhoodId === "none" ? undefined : neighbourhoodId || undefined,
      publicAddressLine: publicAddress.trim(),
      privateAddressLine: privateAddress.trim(),
      latitude: latitude ?? undefined,
      longitude: longitude ?? undefined,
    });

    if (result.error) {
      toast.error("Failed to save", { description: result.error });
    } else {
      // Save image changes: delete removed, insert new, update alt_text
      const supabase = createClient();
      const currentPaths = images.map(img => img.path);
      // Delete images no longer in the list
      if (currentPaths.length > 0) {
        await supabase.from("property_images")
          .delete()
          .eq("property_id", property.id)
          .not("storage_path", "in", `(${currentPaths.map(p => `'${p}'`).join(",")})`);
      } else {
        await supabase.from("property_images").delete().eq("property_id", property.id);
      }
      // Get existing images to avoid duplicates
      const { data: existingImgs } = await supabase.from("property_images")
        .select("storage_path").eq("property_id", property.id);
      const existingPaths = new Set((existingImgs ?? []).map((img: any) => img.storage_path));
      // Insert new images
      const newImages = images.filter(img => !existingPaths.has(img.path));
      for (let i = 0; i < newImages.length; i++) {
        await supabase.from("property_images").insert({
          property_id: property.id,
          public_url: newImages[i].publicUrl,
          storage_path: newImages[i].path,
          alt_text: newImages[i].alt_text || "",
          position: images.indexOf(newImages[i]),
        });
      }

      toast.success("Property updated");
      await invalidateCache([CACHE_TAGS.PROPERTIES, CACHE_TAGS.UNITS]);
      router.push(`/landlord/properties/${property.id}/rooms`);
    }
    setSaving(false);
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Properties" title="Edit property" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in to edit properties.</CardContent></Card>
      </div>
    );
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (error || !property) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Button asChild variant="ghost" size="sm"><Link href="/landlord/properties"><ArrowLeft className="mr-2 h-4 w-4" /> Back to properties</Link></Button>
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="p-6 text-center space-y-3">
            <p className="text-sm text-destructive">{error ?? "Property not found"}</p>
            <p className="text-xs text-muted-foreground">
              This could happen if the property doesn't exist, doesn't belong to you, or the database is unreachable.
            </p>
            <Button asChild variant="outline" size="sm"><Link href="/landlord/properties">Back to properties</Link></Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Button asChild variant="ghost" size="sm"><Link href={`/landlord/properties/${property.id}`}><ArrowLeft className="mr-2 h-4 w-4" /> Back to property</Link></Button>

      <PageHeader eyebrow="Edit property" title={property.name} description="Update property details. Changes are visible immediately." />

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4" /> Property details</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="name">Property name</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Akoka Heights Hostel" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="description">Description</Label>
            <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} rows={4} placeholder="Describe the property..." />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="type">Property type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id="type"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PROPERTY_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="city">City</Label>
              <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="state">State</Label>
              <Input id="state" value={state} onChange={(e) => setState(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="university">University</Label>
              <Select value={universityId} onValueChange={setUniversityId}>
                <SelectTrigger id="university"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {universities.map((u: any) => <SelectItem key={u.id} value={u.id}>{u.short_name} — {u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {neighbourhoods.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor="neighbourhood">Neighbourhood</Label>
              <Select value={neighbourhoodId} onValueChange={setNeighbourhoodId}>
                <SelectTrigger id="neighbourhood"><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {neighbourhoods.map((n: any) => <SelectItem key={n.id} value={n.id}>{n.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="publicAddress">Public address (approximate)</Label>
            <Input id="publicAddress" value={publicAddress} onChange={(e) => setPublicAddress(e.target.value)} placeholder="e.g. Akoka Road, Yaba" />
            <p className="text-xs text-muted-foreground">Shown publicly on the listing. Do not include exact house numbers.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="privateAddress">Private address (exact)</Label>
            <Input id="privateAddress" value={privateAddress} onChange={(e) => setPrivateAddress(e.target.value)} placeholder="e.g. 12 Akoka Road, Yaba, Lagos" />
            <p className="text-xs text-muted-foreground">Shared with students only after a booking is confirmed.</p>
          </div>
          {/* Map picker for coordinates */}
          <div className="space-y-1">
            <Label>Property location on map</Label>
            <p className="text-xs text-muted-foreground">{latitude != null ? "Click the map to update the location, or type the coordinates manually below." : "Location not set — click the map or enter coordinates manually below."}</p>
            <div className="overflow-hidden rounded-xl border border-border">
              <MapContainer
                center={latitude != null && longitude != null ? [latitude, longitude] : [6.5157, 3.3898]}
                zoom={13}
                scrollWheelZoom={false}
                style={{ height: "300px", width: "100%" }}
              >
                <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                <MapClickHandler onSetPosition={(lat, lng) => { setLatitude(lat); setLongitude(lng); }} />
                {latitude != null && longitude != null && (
                  <Marker position={[latitude, longitude]} icon={markerIcon}>
                    <Popup>Property location</Popup>
                  </Marker>
                )}
              </MapContainer>
            </div>
            {/* Manual coordinate input — for cases where the landlord knows
                the exact lat/lng or the map doesn't center on their area. */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="space-y-1">
                <Label htmlFor="manual-lat" className="text-xs">Latitude</Label>
                <Input
                  id="manual-lat"
                  type="number"
                  step="any"
                  value={latitude ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setLatitude(v === "" ? null : parseFloat(v));
                  }}
                  placeholder="e.g. 6.5157"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="manual-lng" className="text-xs">Longitude</Label>
                <Input
                  id="manual-lng"
                  type="number"
                  step="any"
                  value={longitude ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setLongitude(v === "" ? null : parseFloat(v));
                  }}
                  placeholder="e.g. 3.3898"
                />
              </div>
            </div>
            {latitude != null && longitude != null ? (
              <p className="text-xs text-success">✓ Location set: {latitude.toFixed(4)}, {longitude.toFixed(4)}</p>
            ) : (
              <p className="text-xs text-muted-foreground">No location set — click the map or enter coordinates above.</p>
            )}
          </div>
          {/* Property photos */}
          <div className="space-y-2">
            <Label>Property photos</Label>
            <ImageUploadField
              endpoint="/api/uploads/property-image"
              contextField="propertyId"
              contextId={property.id}
              value={images}
              onChange={setImages}
              label="Upload photos"
              description="JPG, PNG, WebP up to 5MB each. Max 10 photos."
              maxFiles={10}
              showAltText
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" asChild><Link href={`/landlord/properties/${property.id}/rooms`}>Cancel</Link></Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving…</> : <><Save className="mr-2 h-4 w-4" /> Save changes</>}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
