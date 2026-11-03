"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRight, Check, Loader2, Building2, MapPin, Sparkles, Camera, ShieldCheck, Save, Upload, AlertCircle } from "lucide-react";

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

// Component that captures map clicks and reports lat/lng to parent
function MapClickHandler({ onSetPosition }: { onSetPosition: (lat: number, lng: number) => void }) {
  const { useMapEvents: useME } = require("react-leaflet");
  if (!useME) return null;
  useME({
    click(e: any) {
      onSetPosition(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";
import { ImageUploadField, type UploadedFile } from "@/components/shared/image-upload-field";
import { useAuth } from "@/lib/auth/auth-context";
import { createProperty } from "@/lib/supabase/landlord-service";
import { fetchUniversities, fetchNeighbourhoods } from "@/lib/supabase/property-service";
import { FACILITY_LABELS } from "@/lib/types";
import type { Facility, PropertyType } from "@/lib/types";
import { cn } from "@/lib/utils";


const PROPERTY_TYPES: { value: string; label: string }[] = [
  { value: "hostel_block", label: "Hostel block" },
  { value: "apartment_building", label: "Apartment building" },
  { value: "terrace_house", label: "Terrace house" },
  { value: "detached_house", label: "Detached house" },
  { value: "self_contain_block", label: "Self-contain block" },
  { value: "shared_house", label: "Shared house" },
];

const FACILITY_OPTIONS = Object.keys(FACILITY_LABELS) as Facility[];

const steps = [
  { id: 1, label: "Property details", icon: Building2 },
  { id: 2, label: "Location", icon: MapPin },
  { id: 3, label: "Facilities", icon: Sparkles },
  { id: 4, label: "Photos", icon: Camera },
  { id: 5, label: "Verification docs", icon: ShieldCheck },
  { id: 6, label: "Review & submit", icon: Check },
];

export default function NewPropertyPage() {
  const router = useRouter();
  const { session } = useAuth();
  const isSupabaseAuth = session?.authenticated === true;
  const [step, setStep] = React.useState(1);
  const [submitting, setSubmitting] = React.useState(false);
  const [universities, setUniversities] = React.useState<any[]>([]);
  const [neighbourhoods, setNeighbourhoods] = React.useState<any[]>([]);

  // Form state
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState("hostel_block");
  const [description, setDescription] = React.useState("");
  const [city, setCity] = React.useState("Lagos");
  const [state, setState] = React.useState("Lagos");
  const [universityId, setUniversityId] = React.useState("");
  const [neighbourhoodId, setNeighbourhoodId] = React.useState("");
  const [publicAddress, setPublicAddress] = React.useState("");
  const [privateAddress, setPrivateAddress] = React.useState("");
  const [latitude, setLatitude] = React.useState<number | null>(null);
  const [longitude, setLongitude] = React.useState<number | null>(null);
  const [facilities, setFacilities] = React.useState<string[]>([]);
  const [rules, setRules] = React.useState<string[]>([]);
  const [pendingPhotos, setPendingPhotos] = React.useState<UploadedFile[]>([]);

  // Verification documents (Step 5) — tied to the property verification case
  const [cacFile, setCacFile] = React.useState<File | null>(null);
  const [idFile, setIdFile] = React.useState<File | null>(null);
  const [utilityFile, setUtilityFile] = React.useState<File | null>(null);

  React.useEffect(() => {
    fetchUniversities().then((res) => { if (res.data) setUniversities(res.data); });
  }, []);

  React.useEffect(() => {
    if (universityId) {
      fetchNeighbourhoods(universityId).then((res) => { if (res.data) setNeighbourhoods(res.data); });
    } else {
      setNeighbourhoods([]);
    }
  }, [universityId]);

  function toggleFacility(f: string) {
    setFacilities((arr) => arr.includes(f) ? arr.filter((x) => x !== f) : [...arr, f]);
  }

  async function handleSubmit() {
    if (!isSupabaseAuth) {
      toast.error("Sign in with a real account to create properties");
      return;
    }
    setSubmitting(true);
    try {
      const result = await createProperty({
        name,
        description,
        type,
        city,
        state,
        universityId: universityId || undefined,
        neighbourhoodId: neighbourhoodId || undefined,
        publicAddressLine: publicAddress,
        privateAddressLine: privateAddress,
        latitude: latitude ?? undefined,
        longitude: longitude ?? undefined,
        facilities,
        rules: rules.map(r => ({ label: r, category: "other" })),
      });
      if (result.error) {
        toast.error("Failed to create property", { description: result.error });
      } else if (result.data) {
        // Persist uploaded photos to property_images table
        if (pendingPhotos.length > 0) {
          try {
            const { createClient } = await import("@/lib/supabase/client");
            const supabase = createClient();
            const imageRows = pendingPhotos.map((p, i) => ({
              property_id: result.data!.id,
              storage_path: p.path,
              public_url: p.publicUrl ?? null,
              alt_text: p.alt_text || "",
              position: i,
            }));
            const { error: imgErr } = await supabase.from("property_images").insert(imageRows);
            if (imgErr) {
              console.error("[properties/new] Failed to persist image rows:", imgErr.message);
              toast.warning("Property created, but some photos could not be saved", {
                description: "You can add photos from the property detail page.",
              });
            }
          } catch (e) {
            console.error("[properties/new] Image persistence error:", e);
          }
        }
        toast.success("Property created", { description: "Uploading verification documents…" });

        // Upload verification documents + create verification case
        if (cacFile && idFile && utilityFile) {
          try {
            const { submitPropertyForVerification } = await import("@/lib/supabase/landlord-service");
            const { createClient } = await import("@/lib/supabase/client");
            const supabase = createClient();
            const { data: { user } } = await supabase.auth.getUser();

            // Step 1: Submit property for verification (creates the verification case)
            const submitResult = await submitPropertyForVerification(result.data.id);
            if (submitResult.error) {
              toast.warning("Property created but verification submission failed", {
                description: submitResult.error + " — you can submit from the property detail page.",
              });
            } else if (submitResult.data) {
              const caseId = submitResult.data.caseId;

              // Step 2: Upload the 3 verification documents
              const uploadDoc = async (file: File, type: string, label: string) => {
                const formData = new FormData();
                formData.append("file", file);
                formData.append("caseId", caseId);
                const res = await fetch("/api/uploads/verification-evidence", {
                  method: "POST",
                  body: formData,
                  credentials: "include",
                });
                const data = await res.json();
                if (!res.ok) throw new Error(`Failed to upload ${label}: ${data.error}`);
                return { type, label, fileName: file.name, storagePath: data.path };
              };

              const evidenceFiles = [
                await uploadDoc(cacFile, "incorporation", "CAC Certificate"),
                await uploadDoc(idFile, "identity", "Government ID"),
                await uploadDoc(utilityFile, "address", "Utility Bill"),
              ];

              // Step 3: Link evidence to the verification case
              for (const evidence of evidenceFiles) {
                await supabase.from("verification_evidence").insert({
                  case_id: caseId,
                  type: evidence.type as any,
                  label: evidence.label,
                  file_name: evidence.fileName,
                  storage_path: evidence.storagePath,
                  uploaded_by: user!.id,
                });
              }

              toast.success("Property submitted for verification", {
                description: "A verification officer will review your documents within 48 hours.",
              });
            }
          } catch (e) {
            toast.warning("Property created but verification documents failed to upload", {
              description: e instanceof Error ? e.message : "You can upload from the verification page.",
            });
          }
        }

        router.push(`/landlord/properties/${result.data.id}`);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="New property"
        title="List a property"
        description="A multi-step wizard to capture everything we need to verify your listing."
      />

      {!isSupabaseAuth && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="p-3 text-xs text-warning-foreground">
            Sign in with a landlord account to create properties.
          </CardContent>
        </Card>
      )}

      {/* Stepper */}
      <nav aria-label="Progress">
        <ol className="flex flex-wrap items-center gap-2">
          {steps.map((s, i) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => step > s.id && setStep(s.id)}
                  disabled={step <= s.id}
                  className={cn("flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    active ? "border-primary bg-primary text-primary-foreground" : done ? "border-success/30 bg-success/10 text-success" : "border-border bg-card text-muted-foreground")}
                >
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-current/20 text-[10px]">
                    {done ? <Check className="h-3 w-3" aria-hidden /> : s.id}
                  </span>
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step 1: Details */}
      {step === 1 && (
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="name">Property name</Label>
                <Input id="name" placeholder="e.g. Akoka Heights Hostel" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Property type</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PROPERTY_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" rows={4} placeholder="Describe the property, its history, what makes it special…" value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="flex justify-end">
                <Button onClick={() => setStep(2)} disabled={!name || !description}>Continue <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Location */}
      {step === 2 && (
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="city">City</Label><Input id="city" value={city} onChange={(e) => setCity(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="state">State</Label><Input id="state" value={state} onChange={(e) => setState(e.target.value)} /></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>University</Label>
                  <Select value={universityId} onValueChange={setUniversityId}>
                    <SelectTrigger><SelectValue placeholder="Select university" /></SelectTrigger>
                    <SelectContent>
                      {universities.map((u) => (
                        <SelectItem key={u.id} value={u.id} className="py-2">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{u.short_name}</span>
                            <span className="text-xs text-muted-foreground line-clamp-1">{u.name}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Neighbourhood</Label>
                  <Select value={neighbourhoodId} onValueChange={setNeighbourhoodId}>
                    <SelectTrigger><SelectValue placeholder="Select neighbourhood" /></SelectTrigger>
                    <SelectContent>
                      {neighbourhoods.map((n) => <SelectItem key={n.id} value={n.id}>{n.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="publicAddress">Public address (approximate)</Label>
                <Input id="publicAddress" placeholder="e.g. St. Finbarr's College Road, Akoka" value={publicAddress} onChange={(e) => setPublicAddress(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="privateAddress">Private address (exact)</Label>
                <Input id="privateAddress" placeholder="e.g. 14 St. Finbarr's College Road, Akoka, Yaba, Lagos" value={privateAddress} onChange={(e) => setPrivateAddress(e.target.value)} />
              </div>
              {/* Geo-coordinates — map picker */}
              <div className="space-y-1.5">
                <Label>Property location on map (optional but recommended)</Label>
                <p className="text-xs text-muted-foreground">Click on the map to set the property's exact location. This helps students find the property.</p>
                <div className="overflow-hidden rounded-xl border border-border">
                  <MapContainer
                    center={[6.5157, 3.3898]}
                    zoom={13}
                    scrollWheelZoom={false}
                    style={{ height: "300px", width: "100%" }}
                  >
                    <TileLayer
                      attribution='&copy; OpenStreetMap contributors'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <MapClickHandler onSetPosition={(lat, lng) => { setLatitude(lat); setLongitude(lng); }} />
                    {latitude != null && longitude != null && (
                      <Marker position={[latitude, longitude]} icon={markerIcon}>
                        <Popup>Property location</Popup>
                      </Marker>
                    )}
                  </MapContainer>
                </div>
                {latitude != null && longitude != null ? (
                  <p className="text-xs text-success">✓ Location set: {latitude.toFixed(4)}, {longitude.toFixed(4)}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">No location set yet — click the map to add one.</p>
                )}
              </div>
              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(1)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
                <Button onClick={() => setStep(3)} disabled={!city || !state || !publicAddress || !privateAddress}>Continue <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Facilities */}
      {step === 3 && (
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              <div>
                <Label>Building-wide facilities</Label>
                <p className="text-xs text-muted-foreground">Tick all facilities available to every resident.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {FACILITY_OPTIONS.map((f) => {
                  const checked = facilities.includes(f);
                  return (
                    <label key={f} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm transition-colors", checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40")}>
                      <Checkbox checked={checked} onCheckedChange={() => toggleFacility(f)} />
                      <span className="flex-1">{FACILITY_LABELS[f]}</span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(2)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
                <Button onClick={() => setStep(4)}>Continue <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 4: Photos */}
      {step === 4 && (
        <Card>
          <CardContent className="p-6">
            <div className="space-y-4">
              <ImageUploadField
                endpoint="/api/uploads/property-image"
                contextField="propertyId"
                value={pendingPhotos}
                onChange={setPendingPhotos}
                maxFiles={10}
                label="Property photographs"
                description="Upload exterior, common areas, and at least one photo per typical room type. JPEG, PNG, WebP, or GIF. Max 5 MB each."
                showAltText
              />
              <div className="flex justify-between">
                <Button variant="ghost" onClick={() => setStep(3)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
                <Button onClick={() => setStep(5)}>Continue <ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 5: Verification documents */}
      {step === 5 && (
        <Card>
          <CardContent className="p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
                Verification documents
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Upload documents to verify your identity and ownership of this property.
                These are tied to THIS property's verification case — a verification officer
                will review them before the property goes live. Each property requires its own
                verification submission.
              </p>
            </div>

            <div className="rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-warning-foreground">
              <p className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  All 3 documents are required. Documents are stored securely and visible only
                  to you and verification officers. Max 10MB each. Formats: PDF, JPG, PNG, WebP.
                </span>
              </p>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label>CAC Certificate (incorporation) <span className="text-destructive">*</span></Label>
                <p className="text-xs text-muted-foreground">Corporate Affairs Commission registration certificate. Required for registered businesses.</p>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => setCacFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
                />
                {cacFile && <p className="text-xs text-success">✓ {cacFile.name}</p>}
              </div>

              <div className="space-y-2">
                <Label>Government ID (NIN, driver's license, or passport) <span className="text-destructive">*</span></Label>
                <p className="text-xs text-muted-foreground">Valid government-issued identification of the property owner or authorized representative.</p>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => setIdFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
                />
                {idFile && <p className="text-xs text-success">✓ {idFile.name}</p>}
              </div>

              <div className="space-y-2">
                <Label>Utility bill (proof of address) <span className="text-destructive">*</span></Label>
                <p className="text-xs text-muted-foreground">Recent utility bill (electricity, water, or gas) showing the property address. Must be ≤ 3 months old.</p>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => setUtilityFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
                />
                {utilityFile && <p className="text-xs text-success">✓ {utilityFile.name}</p>}
              </div>
            </div>

            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(4)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
              <Button onClick={() => setStep(6)} disabled={!cacFile || !idFile || !utilityFile}>
                Continue <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 6: Review & submit */}
      {step === 6 && (
        <Card>
          <CardContent className="p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold">Review & submit for verification</h2>
              <p className="text-sm text-muted-foreground">Check everything before submitting. Your property will be submitted for verification with the uploaded documents.</p>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2 text-sm">
              <div><dt className="text-xs uppercase text-muted-foreground">Name</dt><dd className="font-medium">{name || "—"}</dd></div>
              <div><dt className="text-xs uppercase text-muted-foreground">Type</dt><dd className="font-medium capitalize">{type.replace(/_/g, " ")}</dd></div>
              <div><dt className="text-xs uppercase text-muted-foreground">City/State</dt><dd className="font-medium">{city}, {state}</dd></div>
              <div><dt className="text-xs uppercase text-muted-foreground">Public address</dt><dd className="font-medium">{publicAddress || "—"}</dd></div>
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase text-muted-foreground">Facilities ({facilities.length})</dt>
                <dd className="mt-1 flex flex-wrap gap-1">
                  {facilities.map((f) => <Badge key={f} variant="secondary" className="text-xs">{FACILITY_LABELS[f as Facility]}</Badge>)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs uppercase text-muted-foreground">Verification documents</dt>
                <dd className="mt-1 space-y-1">
                  <p className="text-xs text-success">✓ CAC Certificate: {cacFile?.name}</p>
                  <p className="text-xs text-success">✓ Government ID: {idFile?.name}</p>
                  <p className="text-xs text-success">✓ Utility bill: {utilityFile?.name}</p>
                </dd>
              </div>
            </dl>
            <Separator />
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="p-3 text-xs">
                <p className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    On submit, your property will be created and a <strong>verification case</strong> will be
                    opened with your uploaded documents. A verification officer will review within 48 hours.
                    You'll be notified by email and in-app notification when the review is complete.
                  </span>
                </p>
              </CardContent>
            </Card>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(5)}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back</Button>
              <Button onClick={handleSubmit} disabled={submitting || !isSupabaseAuth}>
                {submitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Submitting…</> : <><Save className="mr-2 h-4 w-4" aria-hidden /> Create & submit for verification</>}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
