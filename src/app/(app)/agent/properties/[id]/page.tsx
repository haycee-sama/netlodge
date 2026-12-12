"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Loader2, AlertCircle, ArrowLeft, DoorOpen, Home, MapPin, FileText,
  Save, Send, Upload, Star, Trash2, Building2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";

interface PropertyDetail {
  id: string; name: string; description: string | null; property_type: string;
  status: string; address: string | null; house_rules: string | null;
  contact_phone: string | null; published_at: string | null;
  universities: { name: string } | null; cities: { name: string } | null; states: { name: string } | null;
}

interface Unit { id: string; name: string; unit_type: string; status: string; capacity: number; rent_kobo: number; }

interface PropertyImage {
  id: string; cloudinary_public_id: string; is_cover: boolean;
  format: string; width: number; height: number; bytes: number; created_at: string;
}

const UNIT_TYPE_LABELS: Record<string, string> = {
  single_room: "Single room", self_contain: "Self-contain", shared_room: "Shared room",
  bed_space: "Bed space", apartment: "Apartment", studio: "Studio",
};

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    published: "default", draft: "secondary", pending_verification: "outline",
    verified: "default", rejected: "destructive", archived: "secondary",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

const CLOUD_NAME = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || "";
function cloudinaryUrl(publicId: string, format?: string, transforms?: string): string {
  const ext = format ? `.${format}` : "";
  const t = transforms ? `${transforms}/` : "";
  return `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${t}${publicId}${ext}`;
}

export default function AgentPropertyDetailPage() {
  const params = useParams<{ id: string }>();
  const propertyId = params.id;
  const [property, setProperty] = React.useState<PropertyDetail | null>(null);
  const [units, setUnits] = React.useState<Unit[]>([]);
  const [images, setImages] = React.useState<PropertyImage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [form, setForm] = React.useState({ name: "", description: "", address: "", house_rules: "", contact_phone: "" });

  async function loadAll() {
    setLoading(true);
    try {
      const [propRes, unitsRes, imgRes] = await Promise.all([
        fetch(`/api/v1/agent/properties/${propertyId}`, { credentials: "include", headers: { Accept: "application/json" } }),
        fetch(`/api/v1/agent/properties/${propertyId}/units`, { credentials: "include", headers: { Accept: "application/json" } }),
        fetch(`/api/v1/agent/properties/${propertyId}/images`, { credentials: "include", headers: { Accept: "application/json" } }),
      ]);
      const propJson = (await propRes.json().catch(() => null)) as { data?: PropertyDetail; error?: { message?: string } } | null;
      const unitsJson = (await unitsRes.json().catch(() => null)) as { data?: Unit[] } | null;
      const imgJson = (await imgRes.json().catch(() => null)) as { data?: PropertyImage[] } | null;
      if (!propRes.ok) setError(propJson?.error?.message ?? `HTTP ${propRes.status}`);
      else if (propJson?.data) {
        const p = propJson.data;
        setProperty(p);
        setForm({ name: p.name, description: p.description ?? "", address: p.address ?? "", house_rules: p.house_rules ?? "", contact_phone: p.contact_phone ?? "" });
        setUnits(unitsJson?.data ?? []);
        setImages(imgJson?.data ?? []);
        setError(null);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadAll(); }, [propertyId]);

  async function saveDetails() {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/agent/properties/${propertyId}`, {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim() || undefined,
          description: form.description.trim() || undefined,
          address: form.address.trim() || undefined,
          house_rules: form.house_rules.trim() || undefined,
          contact_phone: form.contact_phone.trim() || undefined,
        }),
      });
      if (res.ok) { toast.success("Property details saved"); loadAll(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Save failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setSaving(false);
  }

  async function submitForReview() {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/agent/properties/${propertyId}/submit`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } });
      if (res.ok) { toast.success("Submitted for review", { description: "A verification officer will review your listing." }); loadAll(); }
      else { const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Submission failed", { description: j?.error?.message }); }
    } catch { toast.error("Network error"); }
    setSubmitting(false);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return; e.target.value = "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { toast.error("Unsupported format", { description: "Use JPG, PNG, or WebP" }); return; }
    if (file.size > 8 * 1024 * 1024) { toast.error("File too large", { description: "Maximum 8 MB" }); return; }
    setUploading(true);
    try {
      const authRes = await fetch(`/api/v1/agent/properties/${propertyId}/images`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content_type: file.type, file_size: file.size }) });
      if (!authRes.ok) { const j = (await authRes.json().catch(() => null)) as { error?: { message?: string } } | null; toast.error("Upload auth failed", { description: j?.error?.message }); setUploading(false); return; }
      const authJson = (await authRes.json()) as { data?: { upload_url: string; api_key: string; timestamp: string; public_id: string; folder: string; signature: string; overwrite: string; allowed_formats?: string } };
      const fd = new FormData();
      fd.append("file", file);
      fd.append("api_key", authJson.data!.api_key);
      fd.append("timestamp", authJson.data!.timestamp);
      fd.append("public_id", authJson.data!.public_id);
      fd.append("folder", authJson.data!.folder);
      fd.append("signature", authJson.data!.signature);
      fd.append("overwrite", authJson.data!.overwrite);
      if (authJson.data!.allowed_formats) fd.append("allowed_formats", authJson.data!.allowed_formats);
      const cdnRes = await fetch(authJson.data!.upload_url, { method: "POST", body: fd });
      if (!cdnRes.ok) { toast.error("Cloudinary upload failed"); setUploading(false); return; }
      // Register via landlord's register endpoint (agent shares the same property images table)
      const regRes = await fetch(`/api/v1/landlord/properties/${propertyId}/images/register`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cloudinary_public_id: authJson.data!.public_id, is_cover: images.length === 0 }) });
      if (regRes.ok) { toast.success("Photo uploaded"); loadAll(); }
      else { toast.error("Registration failed"); }
    } catch { toast.error("Upload failed"); }
    setUploading(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;
  if (error) return (<div className="mx-auto max-w-3xl space-y-6"><Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back</Link><Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card></div>);
  if (!property) return (<div className="mx-auto max-w-3xl space-y-6"><Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back</Link><Card><CardContent className="p-6 text-sm text-muted-foreground">Property not found.</CardContent></Card></div>);

  const canSubmit = property.status === "draft" || property.status === "unpublished";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to properties</Link>
          <div className="flex items-center gap-3"><h1 className="text-2xl font-bold tracking-tight">{property.name}</h1>{statusBadge(property.status)}</div>
        </div>
        {canSubmit && <Button onClick={submitForReview} disabled={submitting}>{submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Send className="mr-2 h-4 w-4" aria-hidden />} Submit for review</Button>}
      </div>

      <Tabs defaultValue="details">
        <TabsList className="grid w-full grid-cols-3"><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="photos">Photos</TabsTrigger><TabsTrigger value="units">Units{units.length > 0 && ` (${units.length})`}</TabsTrigger></TabsList>

        <TabsContent value="details">
          <Card>
            <CardHeader><CardTitle className="text-lg">Listing details</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="name">Name</Label><Input id="name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="desc">Description</Label><Textarea id="desc" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={4} disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="addr">Address</Label><Input id="addr" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="rules">House rules</Label><Textarea id="rules" value={form.house_rules} onChange={e => setForm(f => ({ ...f, house_rules: e.target.value }))} rows={3} disabled={saving} /></div>
              <div className="space-y-1.5"><Label htmlFor="phone">Contact phone</Label><Input id="phone" value={form.contact_phone} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} disabled={saving} /></div>
              <div className="flex justify-end"><Button onClick={saveDetails} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />} Save changes</Button></div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="photos">
          <Card>
            <CardHeader><div className="flex items-center justify-between"><CardTitle className="text-lg">Property photos</CardTitle><Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>{uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />} Upload</Button><input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleUpload} disabled={uploading} /></div></CardHeader>
            <CardContent>
              {images.length === 0 ? <div className="py-12 text-center"><Building2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden /><p className="text-sm text-muted-foreground">No photos yet. Upload high-quality images.</p></div> : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {images.map(img => (
                    <div key={img.id} className="group relative aspect-square overflow-hidden rounded-lg border">
                      <img src={cloudinaryUrl(img.cloudinary_public_id, img.format, "w_400,h_400,c_fill,q_auto,f_auto")} alt="Property" className="h-full w-full object-cover" />
                      {img.is_cover && <Badge className="absolute left-1 top-1 gap-1"><Star className="h-3 w-3 fill-current" aria-hidden /> Cover</Badge>}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="units">
          <Card>
            <CardHeader><CardTitle className="text-lg">Units ({units.length})</CardTitle></CardHeader>
            <CardContent>{units.length === 0 ? <p className="text-sm text-muted-foreground py-4 text-center">No units have been added to this property yet. Ask the landlord to add its bookable rooms or apartments.</p> : (
              <div className="space-y-2">{units.map(u => (
                <div key={u.id} className="flex items-center justify-between rounded-lg border p-3">
                  <div className="space-y-0.5"><p className="text-sm font-medium">{u.name}</p><p className="text-xs text-muted-foreground">{UNIT_TYPE_LABELS[u.unit_type] ?? u.unit_type} &middot; Cap {u.capacity} &middot; {koboToNaira(u.rent_kobo)}/yr</p></div>
                  <Badge variant={u.status === "available" ? "default" : u.status === "maintenance" || u.status === "off_market" ? "destructive" : "secondary"}>{u.status.replace(/_/g, " ")}</Badge>
                </div>
              ))}</div>
            )}</CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
