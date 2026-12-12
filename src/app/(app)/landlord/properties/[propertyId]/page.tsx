"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Loader2, AlertCircle, Save, Plus, Trash2, Star, Upload, ArrowLeft,
  Building2, Home, DoorOpen, Send, Layers3, BadgeCheck, RefreshCw,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { BulkInventoryDialog } from "@/components/landlord/bulk-inventory-dialog";
import { PropertyVerificationPanel } from "@/components/landlord/property-verification-panel";

// ───────────────────────────────────────────────────────────────────────────────
// Types
// ───────────────────────────────────────────────────────────────────────────────

interface PropertyDetail {
  id: string;
  name: string;
  description: string | null;
  property_type: string;
  status: string;
  verification_status: string;
  address: string | null;
  house_rules: string | null;
  contact_phone: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PropertyImage {
  id: string;
  media_type: string;
  cloudinary_public_id: string;
  is_cover: boolean;
  display_order: number;
  format: string;
  width: number;
  height: number;
  bytes: number;
  created_at: string;
}

interface UnitRow {
  id: string;
  name: string;
  unit_type: string;
  status: string;
  capacity: number;
  rent_kobo: number;
  caution_fee_kobo: number;
  legal_fee_kobo: number;
  available_from: string | null;
  created_at: string;
  floors?: { id: string; label: string; level: number } | null;
}

// ───────────────────────────────────────────────────────────────────────────────
// Helpers
// ───────────────────────────────────────────────────────────────────────────────

const CLOUD_NAME = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "";

function cloudinaryUrl(publicId: string, format?: string, transforms?: string): string {
  const ext = format ? `.${format}` : "";
  const t = transforms ? `${transforms}/` : "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${t}${publicId}${ext}`;
}

function koboToNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(kobo / 100);
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    published: "default",
    draft: "secondary",
    pending_verification: "outline",
    verified: "default",
    rejected: "destructive",
    unpublished: "secondary",
    archived: "secondary",
    suspended: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  hostel_block: "Hostel block",
  apartment_building: "Apartment building",
  terrace_house: "Terrace house",
  detached_house: "Detached house",
  self_contain_block: "Self-contain block",
  shared_house: "Shared house",
};

const UNIT_TYPE_LABELS: Record<string, string> = {
  single_room: "Single room",
  self_contain: "Self-contain",
  shared_room: "Shared room",
  bed_space: "Bed space",
  apartment: "Apartment",
  studio: "Studio",
};

// ───────────────────────────────────────────────────────────────────────────────
// Main page component
// ───────────────────────────────────────────────────────────────────────────────

export default function PropertyEditPage() {
  const params = useParams<{ propertyId: string }>();
  const propertyId = params.propertyId;

  const [property, setProperty] = React.useState<PropertyDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [unitsCount, setUnitsCount] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);

  async function loadProperty() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyDetail; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { setProperty(json?.data ?? null); setError(null); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadProperty(); }, [propertyId]);

  async function submitForVerification() {
    if (!property) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/submit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        toast.success("Property submitted for verification", { description: "A verification officer will review your property. You'll be notified when it's approved." });
        loadProperty();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Submission failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setSubmitting(false);
  }

  async function publishProperty() {
    setPublishing(true);
    try {
      const res = await fetch("/api/v1/landlord/properties/" + propertyId + "/publish", {
        method: "POST", credentials: "include", headers: { Accept: "application/json" },
      });
      const json = await res.json().catch(() => null) as { error?: { message?: string; details?: { missing?: string[] } } } | null;
      if (!res.ok) {
        const missing = json?.error?.details?.missing;
        toast.error("Could not publish property", { description: missing?.length ? "Still needed: " + missing.join(", ") : json?.error?.message });
        return;
      }
      toast.success("Property is now published", { description: "Only this individually verified property is now visible in public discovery." });
      await loadProperty();
    } catch { toast.error("Network error while publishing property"); }
    finally { setPublishing(false); }
  }

  if (loading && !property) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  if (error && !property) return (
    <div className="mx-auto max-w-4xl space-y-6">
      <BackLink propertyId={propertyId} />
      <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
    </div>
  );

  if (!property) return (
    <div className="mx-auto max-w-4xl space-y-6">
      <BackLink propertyId={propertyId} />
      <Card><CardContent className="p-6 text-sm text-muted-foreground">Property not found.</CardContent></Card>
    </div>
  );

  const canSubmit = property.status === "draft";
  const canPublish = property.status === "verified" && property.verification_status === "approved";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {(loading || error) && <Card className="border-border/70"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role={error ? "alert" : "status"}>{error ? `Showing the last successfully loaded property. ${error}` : "Refreshing property details…"}{error ? <Button size="sm" variant="outline" onClick={loadProperty} disabled={loading}>Retry</Button> : <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />}</CardContent></Card>}
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <BackLink propertyId={propertyId} />
          <h1 className="text-2xl font-bold tracking-tight">{property.name}</h1>
          <div className="flex items-center gap-2">
            {statusBadge(property.status)}
            <span className="text-sm text-muted-foreground">{PROPERTY_TYPE_LABELS[property.property_type] ?? property.property_type}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={loadProperty} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>
          {canSubmit && (
            <Button onClick={submitForVerification} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />}
              Submit for verification
            </Button>
          )}
          {canPublish && (
            <Button onClick={publishProperty} disabled={publishing}>
              {publishing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <BadgeCheck className="mr-2 h-4 w-4" aria-hidden />}
              Publish listing
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="details">
        <TabsList className="grid w-full grid-cols-5">
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="facilities">Facilities</TabsTrigger>
          <TabsTrigger value="photos">Photos</TabsTrigger>
          <TabsTrigger value="units">Rooms{unitsCount > 0 && ` (${unitsCount})`}</TabsTrigger>
          <TabsTrigger value="verification">Verification</TabsTrigger>
        </TabsList>

        <TabsContent value="details">
          <DetailsTab propertyId={propertyId} property={property} onSaved={loadProperty} />
        </TabsContent>

        <TabsContent value="facilities">
          <FacilitiesTab propertyId={propertyId} />
        </TabsContent>

        <TabsContent value="photos">
          <PhotosTab propertyId={propertyId} />
        </TabsContent>

        <TabsContent value="units">
          <UnitsTab propertyId={propertyId} onCountChange={setUnitsCount} />
        </TabsContent>
        <TabsContent value="verification">
          <PropertyVerificationPanel propertyId={propertyId} onSubmit={submitForVerification} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function BackLink({ propertyId }: { propertyId: string }) {
  return <Link href="/landlord/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to properties</Link>;
}

// ───────────────────────────────────────────────────────────────────────────────
// Details Tab
// ───────────────────────────────────────────────────────────────────────────────

function DetailsTab({ propertyId, property, onSaved }: { propertyId: string; property: PropertyDetail; onSaved: () => void }) {
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: property.name,
    description: property.description ?? "",
    address: property.address ?? "",
    house_rules: property.house_rules ?? "",
    contact_phone: property.contact_phone ?? "",
  });

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim() || undefined,
          description: form.description.trim() || undefined,
          address: form.address.trim() || undefined,
          house_rules: form.house_rules.trim() || undefined,
          contact_phone: form.contact_phone.trim() || undefined,
        }),
      });
      if (res.ok) { toast.success("Property details saved"); onSaved(); }
      else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Save failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setSaving(false);
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Property details</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} disabled={saving} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Description</Label>
          <Textarea id="description" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={4} disabled={saving} placeholder="Describe the property, location, and what makes it special" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="address">Address</Label>
          <Input id="address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} disabled={saving} placeholder="Street address" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="house_rules">House rules</Label>
          <Textarea id="house_rules" value={form.house_rules} onChange={e => setForm(f => ({ ...f, house_rules: e.target.value }))} rows={3} disabled={saving} placeholder="e.g. No smoking, quiet hours after 10pm" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="contact_phone">Contact phone</Label>
          <Input id="contact_phone" value={form.contact_phone} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} disabled={saving} placeholder="+234..." />
        </div>
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
            Save changes
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ───────────────────────────────────────────────────────────────────────────────
// Facilities Tab
// ───────────────────────────────────────────────────────────────────────────────

function FacilitiesTab({ propertyId }: { propertyId: string }) {
  const [facilities, setFacilities] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [newFacility, setNewFacility] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/facilities`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: string[] } | null;
      setFacilities(json?.data ?? []);
    } catch { /* ignore */ }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, [propertyId]);

  async function addFacility() {
    const f = newFacility.trim();
    if (!f) return;
    setAdding(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/facilities`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facility: f }),
      });
      if (res.ok) { setNewFacility(""); load(); }
      else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Add failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setAdding(false);
  }

  async function removeFacility(facility: string) {
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/facilities?facility=${encodeURIComponent(facility)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) load();
      else toast.error("Remove failed");
    } catch { toast.error("Network error"); }
  }

  if (loading && units.length === 0) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">Facilities & amenities</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input value={newFacility} onChange={e => setNewFacility(e.target.value)} placeholder="e.g. WiFi, Water, Security, Parking" disabled={adding} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addFacility(); } }} />
          <Button onClick={addFacility} disabled={adding || !newFacility.trim()}>
            {adding ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            Add
          </Button>
        </div>
        {facilities.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">No facilities added yet. Add the amenities your property offers.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {facilities.map(f => (
              <Badge key={f} variant="secondary" className="gap-1 pr-1">
                {f}
                <button onClick={() => removeFacility(f)} className="ml-1 rounded-full p-0.5 hover:bg-destructive/20" aria-label={`Remove ${f}`}>
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ───────────────────────────────────────────────────────────────────────────────
// Photos Tab
// ───────────────────────────────────────────────────────────────────────────────

function PhotosTab({ propertyId }: { propertyId: string }) {
  const [images, setImages] = React.useState<PropertyImage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [uploading, setUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/images`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyImage[] } | null;
      setImages(json?.data ?? []);
    } catch { /* ignore */ }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, [propertyId]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = ""; // reset for re-upload

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Unsupported format", { description: "Use JPG, PNG, or WebP" });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error("File too large", { description: "Maximum 8 MB" });
      return;
    }

    setUploading(true);
    try {
      // Step 1: Get signed upload params from our API
      const authRes = await fetch(`/api/v1/landlord/properties/${propertyId}/images`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content_type: file.type, file_size: file.size }),
      });
      if (!authRes.ok) {
        const j = (await authRes.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Upload authorization failed", { description: j?.error?.message });
        setUploading(false);
        return;
      }
      const authJson = (await authRes.json()) as { data?: { upload_url: string; api_key: string; timestamp: string; public_id: string; folder: string; signature: string; expires_at: number; overwrite: string; allowed_formats?: string } };

      // Step 2: Upload directly to Cloudinary
      const formData = new FormData();
      formData.append("file", file);
      formData.append("api_key", authJson.data!.api_key);
      formData.append("timestamp", authJson.data!.timestamp);
      formData.append("public_id", authJson.data!.public_id);
      formData.append("folder", authJson.data!.folder);
      formData.append("signature", authJson.data!.signature);
      formData.append("overwrite", authJson.data!.overwrite);
      if (authJson.data!.allowed_formats) formData.append("allowed_formats", authJson.data!.allowed_formats);

      const cdnRes = await fetch(authJson.data!.upload_url, { method: "POST", body: formData });
      if (!cdnRes.ok) {
        toast.error("Cloudinary upload failed", { description: `HTTP ${cdnRes.status}` });
        setUploading(false);
        return;
      }

      // Step 3: Register the uploaded asset in our DB
      const isFirstImage = images.length === 0;
      const regRes = await fetch(`/api/v1/landlord/properties/${propertyId}/images/register`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cloudinary_public_id: authJson.data!.public_id, is_cover: isFirstImage }),
      });
      if (regRes.ok) {
        toast.success("Photo uploaded");
        load();
      } else {
        const j = (await regRes.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Registration failed", { description: j?.error?.message });
      }
    } catch (err) {
      toast.error("Upload failed", { description: String(err) });
    }
    setUploading(false);
  }

  async function setCover(imageId: string) {
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/images/${imageId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_cover: true }),
      });
      if (res.ok) { toast.success("Cover image updated"); load(); }
      else toast.error("Failed to set cover");
    } catch { toast.error("Network error"); }
  }

  async function deleteImage(imageId: string) {
    if (!confirm("Delete this photo? This cannot be undone.")) return;
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/images/${imageId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) { toast.success("Photo deleted"); load(); }
      else toast.error("Delete failed");
    } catch { toast.error("Network error"); }
  }

  if (loading) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg">Property photos</CardTitle>
          <Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />}
            Upload photo
          </Button>
          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleUpload} disabled={uploading} />
        </div>
      </CardHeader>
      <CardContent>
        {images.length === 0 ? (
          <div className="py-12 text-center">
            <Building2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">No photos yet. Upload high-quality images of your property.</p>
            <p className="text-xs text-muted-foreground mt-1">JPG, PNG, or WebP. Max 8 MB. Up to 50 photos.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {images.map(img => (
              <div key={img.id} className="group relative aspect-square overflow-hidden rounded-lg border">
                <img src={cloudinaryUrl(img.cloudinary_public_id, img.format, "w_400,h_400,c_fill,q_auto,f_auto")} alt="Property photo" className="h-full w-full object-cover" />
                {img.is_cover && <Badge className="absolute left-1 top-1 gap-1"><Star className="h-3 w-3 fill-current" aria-hidden /> Cover</Badge>}
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/70 to-transparent p-1 opacity-0 transition-opacity group-hover:opacity-100">
                  {!img.is_cover && (
                    <button onClick={() => setCover(img.id)} className="rounded p-1 text-white hover:bg-white/20" title="Set as cover">
                      <Star className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                  <button onClick={() => deleteImage(img.id)} className="ml-auto rounded p-1 text-white hover:bg-destructive/80" title="Delete">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ───────────────────────────────────────────────────────────────────────────────
// Units Tab
// ───────────────────────────────────────────────────────────────────────────────

function UnitsTab({ propertyId, onCountChange }: { propertyId: string; onCountChange?: (n: number) => void }) {
  const [units, setUnits] = React.useState<UnitRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [bulkOpen, setBulkOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    unit_type: "",
    capacity: "1",
    rent_kobo: "",
    caution_fee_kobo: "0",
    legal_fee_kobo: "0",
    available_from: "",
  });

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: UnitRow[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { const d = json?.data ?? []; setUnits(d); setError(null); onCountChange?.(d.length); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { load(); }, [propertyId]);

  async function createUnit() {
    if (!form.name.trim()) { toast.error("Unit name is required"); return; }
    if (!form.unit_type) { toast.error("Unit type is required"); return; }
    if (!form.rent_kobo || Number(form.rent_kobo) <= 0) { toast.error("Rent is required"); return; }
    setCreating(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          unit_type: form.unit_type,
          capacity: Number(form.capacity),
          rent_kobo: Number(form.rent_kobo),
          caution_fee_kobo: Number(form.caution_fee_kobo),
          legal_fee_kobo: Number(form.legal_fee_kobo),
          available_from: form.available_from || undefined,
        }),
      });
      if (res.ok) {
        toast.success("Unit created");
        setCreateOpen(false);
        setForm({ name: "", unit_type: "", capacity: "1", rent_kobo: "", caution_fee_kobo: "0", legal_fee_kobo: "0", available_from: "" });
        load();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Creation failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  if (loading) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-lg">Rooms ({units.length})</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>
            <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}><Layers3 className="mr-2 h-4 w-4" aria-hidden /> Bulk add by floor</Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Add room</Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {(loading || error) && units.length > 0 ? <div role={error ? "alert" : "status"} className="mb-3 flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{error ? `Showing the last successful room inventory. ${error}` : "Refreshing room inventory…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={load}>Try again</Button> : <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />}</div> : null}
        {error && units.length === 0 ? (
          <div className="flex items-center justify-between gap-3 text-sm text-destructive"><span>{error}</span><Button size="sm" variant="outline" onClick={load}>Try again</Button></div>
        ) : units.length === 0 ? (
          <div className="py-12 text-center">
            <DoorOpen className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">No units yet. Add bookable rooms or apartments to this property.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {units.map(u => (
              <div key={u.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{u.name}</span>
                    <Badge variant={u.status === "available" ? "default" : u.status === "maintenance" || u.status === "off_market" ? "destructive" : "secondary"}>{u.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {UNIT_TYPE_LABELS[u.unit_type] ?? u.unit_type} {u.floors?.label ? "· " + u.floors.label : ""} &middot; Cap {u.capacity} &middot; {koboToNaira(u.rent_kobo)}/yr
                  </p>
                </div>
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/landlord/properties/${propertyId}/units/${u.id}`}>Edit</Link>
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {/* Create Unit Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Add a new unit</DialogTitle>
            <DialogDescription>Create a bookable room or apartment. You can edit details after creation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="unit-name">Unit name / identifier *</Label>
              <Input id="unit-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Room 101, Flat A" disabled={creating} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="unit-type">Type *</Label>
                <Select value={form.unit_type} onValueChange={v => setForm(f => ({ ...f, unit_type: v }))} disabled={creating}>
                  <SelectTrigger id="unit-type"><SelectValue placeholder="Select" /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(UNIT_TYPE_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unit-capacity">Capacity</Label>
                <Input id="unit-capacity" type="number" min={1} max={20} value={form.capacity} onChange={e => setForm(f => ({ ...f, capacity: e.target.value }))} disabled={creating} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="unit-rent">Annual rent (in kobo) *</Label>
              <Input id="unit-rent" type="number" min={0} value={form.rent_kobo} onChange={e => setForm(f => ({ ...f, rent_kobo: e.target.value }))} placeholder="e.g. 25000000 for ₦250,000" disabled={creating} />
              {form.rent_kobo && Number(form.rent_kobo) > 0 && <p className="text-xs text-muted-foreground">= {koboToNaira(Number(form.rent_kobo))}/year</p>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="unit-caution">Caution fee (kobo)</Label>
                <Input id="unit-caution" type="number" min={0} value={form.caution_fee_kobo} onChange={e => setForm(f => ({ ...f, caution_fee_kobo: e.target.value }))} disabled={creating} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unit-legal">Legal fee (kobo)</Label>
                <Input id="unit-legal" type="number" min={0} value={form.legal_fee_kobo} onChange={e => setForm(f => ({ ...f, legal_fee_kobo: e.target.value }))} disabled={creating} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="unit-available">Available from (optional)</Label>
              <Input id="unit-available" type="date" value={form.available_from} onChange={e => setForm(f => ({ ...f, available_from: e.target.value }))} disabled={creating} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={createUnit} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Plus className="mr-2 h-4 w-4" aria-hidden />}
              Create unit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BulkInventoryDialog
        propertyId={propertyId}
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onCreated={() => { void load(); }}
      />
    </Card>
  );
}
