"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Building2, DoorOpen, Layers, Home, Loader2, Edit2, Settings, Plus, ShieldCheck, Upload, AlertCircle, CheckCircle2, Clock, Lock, Eye } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, StatCard, EmptyState } from "@/components/shared/page-components";
import { PropertyStatusBadge, VerificationBadge, RoomStatusBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { fetchLandlordProperty, fetchFloors, fetchRooms, submitPropertyForVerification } from "@/lib/supabase/landlord-service";
import { createClient } from "@/lib/supabase/client";
import { UNIT_TYPE_LABELS } from "@/lib/types";
import { formatNgn } from "@/lib/utils/format";
import { toast } from "sonner";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const FACILITY_LABELS: Record<string, string> = {
  wifi: "Wi-Fi", power_backup: "Power backup", water_borehole: "Borehole water",
  cctv: "CCTV", security_guard: "Security guard", parking: "Parking",
  kitchen_shared: "Shared kitchen", kitchen_private: "Private kitchen",
  laundry: "Laundry", study_room: "Study room", gym: "Gym",
  common_room: "Common room", generator: "Generator", solar_power: "Solar power",
  waste_disposal: "Waste disposal", furnished: "Furnished", wardrobe: "Wardrobe",
  bed_mattress: "Bed & mattress", desk_chair: "Desk & chair", ac: "Air conditioning",
  fan: "Ceiling fan", ensuite_bathroom: "Ensuite bathroom", shared_bathroom: "Shared bathroom",
  balcony: "Balcony", window: "Window",
};

export default function LandlordPropertyDetailPage() {
  const params = useParams<{ id: string }>();
  const { session } = useAuth();
  const [property, setProperty] = React.useState<any>(null);
  const [floors, setFloors] = React.useState<any[]>([]);
  const [rooms, setRooms] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [roomSort, setRoomSort] = React.useState<"identifier" | "price" | "status">("identifier");
  // Bulk pricing state
  const [bulkRent, setBulkRent] = React.useState("");
  const [bulkFloorId, setBulkFloorId] = React.useState("");
  const [bulkFloorRent, setBulkFloorRent] = React.useState("");
  const [bulkCaution, setBulkCaution] = React.useState("");
  const [bulkLegalPct, setBulkLegalPct] = React.useState("");
  const [bulkPricingLoading, setBulkPricingLoading] = React.useState(false);
  const isSupabaseAuth = session?.authenticated === true;

  const fetchData = React.useCallback(async () => {
    if (!params.id || !isSupabaseAuth) { setLoading(false); return; }
    setLoading(true);
    const [propRes, floorsRes, roomsRes] = await Promise.all([
      fetchLandlordProperty(params.id),
      fetchFloors(params.id),
      fetchRooms(params.id),
    ]);
    if (propRes.data) setProperty(propRes.data);
    if (propRes.error) setError(propRes.error);
    if (floorsRes.data) setFloors(floorsRes.data);
    if (roomsRes.data) setRooms(roomsRes.data);
    setLoading(false);
  }, [params.id, isSupabaseAuth]);

  React.useEffect(() => { fetchData(); }, [fetchData]);

  async function handleBulkPricing(mode: "all" | "floor", data: Record<string, any>) {
    if (!params.id) return;
    setBulkPricingLoading(true);
    try {
      const res = await fetch(`/api/landlord/properties/${params.id}/bulk-pricing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ mode, ...data }),
      });
      const result = await res.json();
      if (!res.ok) {
        toast.error("Failed to update pricing", { description: result.error });
      } else {
        toast.success("Pricing updated", { description: result.message });
        await fetchData(); // Refresh rooms
      }
    } catch (e) {
      toast.error("Failed to update pricing", { description: sanitizeError(e) });
    } finally {
      setBulkPricingLoading(false);
    }
  }

  if (loading) {
    return <div className="mx-auto max-w-5xl"><div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div></div>;
  }

  if (error || !property) {
    return (
      <div className="mx-auto max-w-5xl">
        <EmptyState icon={<Building2 className="h-5 w-5" aria-hidden />} title="Property not found" description={error ?? "This property may not exist or you don't have access."} />
        <Button asChild variant="outline"><Link href="/landlord/properties">Back to properties</Link></Button>
      </div>
    );
  }

  const facilities = (property.property_facilities ?? []).map((f: any) => f.facility);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Button asChild variant="ghost" size="sm"><Link href="/landlord/properties"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden /> Back to properties</Link></Button>

      <PageHeader
        eyebrow={property.public_address_line}
        title={property.name}
        description={property.description?.slice(0, 200)}
        actions={
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm"><Link href={`/landlord/properties/${property.id}/edit`}><Edit2 className="mr-2 h-4 w-4" aria-hidden />Edit</Link></Button>
            <Button asChild size="sm"><Link href={`/landlord/properties/${property.id}/rooms`}><DoorOpen className="mr-2 h-4 w-4" aria-hidden />Manage rooms</Link></Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <PropertyStatusBadge status={property.status} />
        <VerificationBadge status={property.verification_status} />
        <Badge variant="outline" className="capitalize">{property.type?.replace(/_/g, " ")}</Badge>
        {property.structure_locked && (
          <Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning">
            <Lock className="mr-1 h-3 w-3" /> Structure locked
          </Badge>
        )}

        {/* Submit for verification — always shown, adapts to status */}
        <SubmitVerificationButton
          propertyId={property.id}
          propertyStatus={property.status}
          verificationStatus={property.verification_status}
          onSubmitted={fetchData}
        />
      </div>

      {/* Structure lock banner */}
      {property.structure_locked && (
        <Alert className="border-warning/30 bg-warning/5">
          <Lock className="h-4 w-4 text-warning" aria-hidden />
          <AlertDescription className="text-sm">
            <strong>Structure locked by verification.</strong> Floors and rooms cannot be added or removed while the property is locked. Contact support to request changes.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total units" value={property.total_units} icon={<DoorOpen className="h-4 w-4" aria-hidden />} />
        <StatCard label="Available" value={property.available_units} icon={<Home className="h-4 w-4" aria-hidden />} />
        <StatCard label="Floors" value={property.total_floors} icon={<Layers className="h-4 w-4" aria-hidden />} />
        <StatCard label="Price from" value={formatNgn(property.price_from_kobo)} icon={<Building2 className="h-4 w-4" aria-hidden />} />
      </div>

      <Tabs defaultValue="rooms">
        <TabsList>
          <TabsTrigger value="rooms">Rooms ({rooms.length})</TabsTrigger>
          <TabsTrigger value="floors">Floors ({floors.length})</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
          <TabsTrigger value="facilities">Facilities ({facilities.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="rooms" className="space-y-4">
          {/* Mini-analysis */}
          {rooms.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg bg-muted/50 p-3 text-center">
                <p className="text-2xl font-bold">{rooms.length}</p>
                <p className="text-xs text-muted-foreground">Total rooms</p>
              </div>
              <div className="rounded-lg bg-success/10 p-3 text-center">
                <p className="text-2xl font-bold text-success">{rooms.filter(r => r.status === "available").length}</p>
                <p className="text-xs text-muted-foreground">Available</p>
              </div>
              <div className="rounded-lg bg-info/10 p-3 text-center">
                <p className="text-2xl font-bold text-info">{rooms.filter(r => r.status === "occupied").length}</p>
                <p className="text-xs text-muted-foreground">Occupied</p>
              </div>
              <div className="rounded-lg bg-primary/10 p-3 text-center">
                <p className="text-2xl font-bold text-primary">{formatNgn(Math.round(rooms.reduce((s, r) => s + (r.annual_rent_kobo ?? 0), 0) / rooms.length))}</p>
                <p className="text-xs text-muted-foreground">Avg rent/yr</p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{rooms.filter((r) => r.status === "available").length} of {rooms.length} rooms available</p>
            <div className="flex items-center gap-2">
              <Select value={roomSort} onValueChange={(v) => setRoomSort(v as any)}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="identifier">Sort: Name</SelectItem>
                  <SelectItem value="price">Sort: Price</SelectItem>
                  <SelectItem value="status">Sort: Status</SelectItem>
                </SelectContent>
              </Select>
              <Button asChild size="sm"><Link href={`/landlord/properties/${property.id}/rooms`}><DoorOpen className="mr-2 h-4 w-4" aria-hidden />Manage rooms</Link></Button>
            </div>
          </div>
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {[...rooms].sort((a, b) => {
                  if (roomSort === "price") return (a.annual_rent_kobo ?? 0) - (b.annual_rent_kobo ?? 0);
                  if (roomSort === "status") return (a.status ?? "").localeCompare(b.status ?? "");
                  return (a.identifier ?? "").localeCompare(b.identifier ?? "");
                }).slice(0, 20).map((r) => (
                  <li key={r.id} className="flex items-center justify-between p-4">
                    <div>
                      <p className="font-medium">Unit {r.identifier}</p>
                      <p className="text-xs text-muted-foreground">{(UNIT_TYPE_LABELS as any)[r.unit_type] ?? r.unit_type} · sleeps {r.capacity}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <RoomStatusBadge status={r.status} />
                      <span className="text-sm font-medium">{formatNgn(r.annual_rent_kobo)}</span>
                      <Button asChild size="sm" variant="ghost"><Link href={`/landlord/rooms/${r.id}`}><Eye className="h-3.5 w-3.5" /></Link></Button>
                      <Button asChild size="sm" variant="ghost"><Link href={`/landlord/rooms/${r.id}/edit`}><Edit2 className="h-3.5 w-3.5" /></Link></Button>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="floors" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{floors.length} floors</p>
            <Button asChild size="sm"><Link href={`/landlord/properties/${property.id}/floors`}><Layers className="mr-2 h-4 w-4" aria-hidden />Manage floors</Link></Button>
          </div>
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {floors.map((f) => (
                  <li key={f.id} className="flex items-center justify-between p-4">
                    <div>
                      <p className="font-medium">{f.label}</p>
                      <p className="text-xs text-muted-foreground">Level {f.level} · {f.room_count} rooms · {f.available_count} available</p>
                    </div>
                    {f.default_price_kobo && <span className="text-sm text-muted-foreground">{formatNgn(f.default_price_kobo)}/yr default</span>}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pricing" className="space-y-4">
          {property.structure_locked ? (
            <Card className="border-warning/30 bg-warning/5">
              <CardContent className="p-4 text-sm text-warning">
                Pricing is locked. Contact verification to make changes.
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Set rent for entire property */}
              <Card>
                <CardHeader><CardTitle className="text-base">Set rent for entire property</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">Apply the same annual rent to all {rooms.length} rooms in this property.</p>
                  <div className="flex items-end gap-3">
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="bulk-rent">Annual rent (₦)</Label>
                      <Input id="bulk-rent" type="number" min={0} placeholder="e.g. 450000" value={bulkRent} onChange={(e) => setBulkRent(e.target.value)} />
                    </div>
                    <Button disabled={bulkPricingLoading || !bulkRent} onClick={() => handleBulkPricing("all", { rentNaira: Number(bulkRent) })}>
                      {bulkPricingLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Apply to all
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Set rent per floor */}
              <Card>
                <CardHeader><CardTitle className="text-base">Set rent per floor</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">Apply a different rent to all rooms on a specific floor.</p>
                  <div className="flex items-end gap-3">
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="floor-select">Floor</Label>
                      <Select value={bulkFloorId} onValueChange={setBulkFloorId}>
                        <SelectTrigger id="floor-select"><SelectValue placeholder="Select floor" /></SelectTrigger>
                        <SelectContent>
                          {floors.map((f) => (
                            <SelectItem key={f.id} value={f.id}>{f.label} (Level {f.level})</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="w-40 space-y-1">
                      <Label htmlFor="floor-rent">Annual rent (₦)</Label>
                      <Input id="floor-rent" type="number" min={0} placeholder="e.g. 450000" value={bulkFloorRent} onChange={(e) => setBulkFloorRent(e.target.value)} />
                    </div>
                    <Button disabled={bulkPricingLoading || !bulkFloorId || !bulkFloorRent} onClick={() => handleBulkPricing("floor", { floorId: bulkFloorId, rentNaira: Number(bulkFloorRent) })}>
                      {bulkPricingLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      Apply
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Set caution deposit + legal fee for entire property */}
              <Card>
                <CardHeader><CardTitle className="text-base">Set caution deposit & legal fee</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">Caution deposit and legal fee are the same for all rooms in a property. Enter values in naira and percentage.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="bulk-caution">Caution deposit (₦)</Label>
                      <Input id="bulk-caution" type="number" min={0} placeholder="e.g. 50000" value={bulkCaution} onChange={(e) => setBulkCaution(e.target.value)} />
                      <p className="text-[10px] text-muted-foreground">Refundable at move-out</p>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="bulk-legal">Legal fee rate (%)</Label>
                      <Input id="bulk-legal" type="number" min={0} max={100} step="0.1" placeholder="e.g. 1.5" value={bulkLegalPct} onChange={(e) => setBulkLegalPct(e.target.value)} />
                      <p className="text-[10px] text-muted-foreground">Tenancy agreement preparation</p>
                    </div>
                  </div>
                  <Button
                    disabled={bulkPricingLoading || (!bulkCaution && !bulkLegalPct)}
                    onClick={() => handleBulkPricing("all", {
                      cautionDepositNaira: bulkCaution ? Number(bulkCaution) : undefined,
                      legalFeeRatePct: bulkLegalPct ? Number(bulkLegalPct) : undefined,
                    })}
                  >
                    {bulkPricingLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Apply to all rooms
                  </Button>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        <TabsContent value="facilities">
          <Card>
            <CardContent className="p-4">
              <div className="flex flex-wrap gap-2">
                {facilities.map((f: string) => (
                  <Badge key={f} variant="secondary">{FACILITY_LABELS[f] ?? f.replace(/_/g, " ")}</Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SubmitVerificationButton — opens a modal to submit/resubmit verification.
// Handles: draft (initial submit), rejected (resubmit with reason shown),
// info_requested (resubmit with requested info shown), pending/under_review
// (shows "under review" — button disabled, no resubmit allowed).
// Duplicate prevention is enforced both in the UI (disabled button) and
// in the submitPropertyForVerification() service function.
// ---------------------------------------------------------------------------

function SubmitVerificationButton({
  propertyId,
  propertyStatus,
  verificationStatus,
  onSubmitted,
}: {
  propertyId: string;
  propertyStatus: string;
  verificationStatus: string;
  onSubmitted: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [notes, setNotes] = React.useState("");
  const [uploadedFiles, setUploadedFiles] = React.useState<string[]>([]);

  // Determine the UI state based on property + verification status
  const isDraft = propertyStatus === "draft";
  const isRejected = verificationStatus === "rejected";
  const isInfoRequested = verificationStatus === "needs_information";
  const isPending = ["pending", "under_review"].includes(verificationStatus);
  const isApproved = verificationStatus === "approved";

  // Button label + variant based on state
  let buttonLabel = "Submit for verification";
  let buttonVariant: "default" | "outline" | "secondary" = "default";
  let buttonDisabled = false;
  let buttonIcon = <ShieldCheck className="mr-2 h-3.5 w-3.5" />;

  if (isApproved) {
    return (
      <Badge variant="outline" className="gap-1.5 border-success/30 bg-success/5 text-success">
        <CheckCircle2 className="h-3.5 w-3.5" /> Verified
      </Badge>
    );
  }
  if (isPending) {
    buttonLabel = "Under review";
    buttonVariant = "secondary";
    buttonDisabled = true;
    buttonIcon = <Clock className="mr-2 h-3.5 w-3.5" />;
  } else if (isRejected) {
    buttonLabel = "Resubmit for verification";
    buttonVariant = "default";
  } else if (isInfoRequested) {
    buttonLabel = "Resubmit with updated info";
    buttonVariant = "default";
  }

  async function handleSubmit() {
    setSubmitting(true);
    const result = await submitPropertyForVerification(propertyId);
    if (result.error) {
      toast.error("Failed to submit", { description: result.error });
    } else {
      // Insert verification_evidence rows for any uploaded files
      if (uploadedFiles.length > 0) {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        // Get the latest verification case for this property
        const { data: caseRow } = await supabase
          .from("verification_cases")
          .select("id")
          .eq("property_id", propertyId)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

        if (caseRow?.id && user) {
          for (const fileUrl of uploadedFiles) {
            const fileName = fileUrl.split("/").pop() ?? "evidence";
            await supabase.from("verification_evidence").insert({
              case_id: caseRow.id,
              type: "other",
              label: fileName,
              file_name: fileName,
              storage_path: fileUrl,
              uploaded_by: user.id,
            });
          }
        }
      }
      toast.success(isDraft ? "Property submitted for verification" : "Property resubmitted for verification", {
        description: "A verification officer will review within 48 hours.",
      });
      setOpen(false);
      setUploadedFiles([]);
      onSubmitted();
    }
    setSubmitting(false);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    for (const file of Array.from(files)) {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("propertyId", propertyId);
      const res = await fetch("/api/uploads/verification-evidence", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      const data = await res.json();
      if (data.publicUrl || data.signedUrl) {
        setUploadedFiles((prev) => [...prev, data.publicUrl ?? data.signedUrl]);
      } else {
        toast.error(`Failed to upload ${file.name}`, { description: data.error });
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={buttonVariant} disabled={buttonDisabled || submitting}>
          {submitting ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : buttonIcon}
          {buttonLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isDraft ? "Submit property for verification" : "Resubmit for verification"}
          </DialogTitle>
          <DialogDescription>
            A verification officer will review your property within 48 hours. Upload your CAC certificate, government-issued ID, and utility bill below.
          </DialogDescription>
        </DialogHeader>

        {/* Status-specific messages */}
        {isRejected && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Previous submission rejected</p>
              <p className="text-xs mt-1">Review the rejection reason (if provided) and upload updated documents before resubmitting.</p>
            </div>
          </div>
        )}
        {isInfoRequested && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-warning-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Additional information requested</p>
              <p className="text-xs mt-1">The verification officer requested more information. Please upload the requested documents and resubmit.</p>
            </div>
          </div>
        )}

        {/* Document upload */}
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="verification-docs">Verification documents</Label>
            <div className="rounded-lg border-2 border-dashed border-border p-4 text-center">
              <Upload className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">Click to upload CAC, ID, or utility bill</p>
              <p className="text-xs text-muted-foreground">JPEG, PNG, or PDF — max 10MB each</p>
              <input
                id="verification-docs"
                type="file"
                multiple
                accept="image/jpeg,image/png,application/pdf,image/webp"
                onChange={handleFileUpload}
                className="mt-2 text-xs"
              />
            </div>
            {uploadedFiles.length > 0 && (
              <ul className="mt-2 space-y-1">
                {uploadedFiles.map((url, i) => (
                  <li key={i} className="flex items-center gap-2 text-xs text-success">
                    <CheckCircle2 className="h-3 w-3" /> Uploaded document {i + 1}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="verification-notes">Additional notes (optional)</Label>
            <Textarea
              id="verification-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Add any context for the verification officer..."
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Submitting…</> : "Submit for verification"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
