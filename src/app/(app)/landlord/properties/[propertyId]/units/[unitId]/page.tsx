"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, Save, ArrowLeft, DoorOpen, Users, Plus, Trash2, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

interface UnitDetail {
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
  updated_at: string;
}

const UNIT_TYPE_LABELS: Record<string, string> = {
  single_room: "Single room",
  self_contain: "Self-contain",
  shared_room: "Shared room",
  bed_space: "Bed space",
  apartment: "Apartment",
  studio: "Studio",
};

function koboToNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(kobo / 100);
}

export default function UnitDetailPage() {
  const params = useParams<{ propertyId: string; unitId: string }>();
  const { propertyId, unitId } = params;

  const [unit, setUnit] = React.useState<UnitDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    capacity: "1",
    rent_kobo: "",
    caution_fee_kobo: "0",
    legal_fee_kobo: "0",
    available_from: "",
    status: "available",
  });
  const [facilities, setFacilities] = React.useState<string[]>([]);
  const [newFacility, setNewFacility] = React.useState("");
  const [occupants, setOccupants] = React.useState<{ booking_id: string; reference: string; status: string; student_name: string; student_email: string | null; student_phone: string | null; check_in_date: string; check_out_date: string }[]>([]);

  async function loadUnit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: UnitDetail; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else if (json?.data) {
        const u = json.data;
        setUnit(u);
        setForm({
          name: u.name,
          capacity: String(u.capacity),
          rent_kobo: String(u.rent_kobo),
          caution_fee_kobo: String(u.caution_fee_kobo),
          legal_fee_kobo: String(u.legal_fee_kobo),
          available_from: u.available_from ?? "",
          status: u.status,
        });
        setError(null);
      }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadUnit(); }, [propertyId, unitId]);

  React.useEffect(() => {
    if (!unitId) return;
    (async () => {
      try {
        const [fRes, oRes] = await Promise.all([
          fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}/facilities`, { credentials: "include", headers: { Accept: "application/json" } }),
          fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}/occupants`, { credentials: "include", headers: { Accept: "application/json" } }),
        ]);
        const fJson = (await fRes.json().catch(() => null)) as { data?: string[] } | null;
        const oJson = (await oRes.json().catch(() => null)) as { data?: typeof occupants } | null;
        setFacilities(fJson?.data ?? []);
        setOccupants(oJson?.data ?? []);
      } catch { /* ignore */ }
    })();
  }, [propertyId, unitId]);

  async function addFacility() {
    const f = newFacility.trim(); if (!f) return;
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}/facilities`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ facility: f }) });
      if (res.ok) { setNewFacility(""); setFacilities(prev => [...prev, f].sort()); }
    } catch { /* ignore */ }
  }
  async function removeFacility(f: string) {
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}/facilities?facility=${encodeURIComponent(f)}`, { method: "DELETE", credentials: "include" });
      if (res.ok) setFacilities(prev => prev.filter(x => x !== f));
    } catch { /* ignore */ }
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/landlord/properties/${propertyId}/units/${unitId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim() || undefined,
          capacity: Number(form.capacity),
          rent_kobo: Number(form.rent_kobo),
          caution_fee_kobo: Number(form.caution_fee_kobo),
          legal_fee_kobo: Number(form.legal_fee_kobo),
          available_from: form.available_from || null,
          status: form.status,
        }),
      });
      if (res.ok) { toast.success("Unit saved"); loadUnit(); }
      else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Save failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setSaving(false);
  }

  if (loading && !unit) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  if (error && !unit) return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href={`/landlord/properties/${propertyId}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to property</Link>
      <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
    </div>
  );

  if (!unit) return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href={`/landlord/properties/${propertyId}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to property</Link>
      <Card><CardContent className="p-6 text-sm text-muted-foreground">Unit not found.</CardContent></Card>
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <Link href={`/landlord/properties/${propertyId}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to property</Link>
          <Button size="sm" variant="outline" onClick={loadUnit} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{unit.name}</h1>
        <div className="flex items-center gap-2">
          <Badge variant={unit.status === "available" ? "default" : unit.status === "maintenance" || unit.status === "off_market" ? "destructive" : "secondary"}>{unit.status.replace(/_/g, " ")}</Badge>
          <span className="text-sm text-muted-foreground">{UNIT_TYPE_LABELS[unit.unit_type] ?? unit.unit_type}</span>
        </div>
      </div>

      {(loading || error) && <Card className="border-border/70"><CardContent className="flex items-center justify-between gap-3 p-3 text-xs text-muted-foreground" role={error ? "alert" : "status"}>{error ? `Showing the last successfully loaded unit. ${error}` : "Refreshing unit details…"}{error ? <Button size="sm" variant="outline" onClick={loadUnit} disabled={loading}>Retry</Button> : <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />}</CardContent></Card>}
      {/* Edit form */}
      <Card>
        <CardHeader><CardTitle className="text-lg">Unit details</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Name / identifier</Label>
            <Input id="name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} disabled={saving} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="capacity">Capacity</Label>
              <Input id="capacity" type="number" min={1} max={20} value={form.capacity} onChange={e => setForm(f => ({ ...f, capacity: e.target.value }))} disabled={saving} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status">Status</Label>
              <Select value={form.status} onValueChange={v => setForm(f => ({ ...f, status: v }))} disabled={saving}>
                <SelectTrigger id="status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="available">Available</SelectItem>
                  <SelectItem value="held">Held</SelectItem>
                  <SelectItem value="maintenance">Maintenance</SelectItem>
                  <SelectItem value="off_market">Off market</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rent">Annual rent (kobo)</Label>
            <Input id="rent" type="number" min={0} value={form.rent_kobo} onChange={e => setForm(f => ({ ...f, rent_kobo: e.target.value }))} disabled={saving} />
            {form.rent_kobo && Number(form.rent_kobo) > 0 && <p className="text-xs text-muted-foreground">= {koboToNaira(Number(form.rent_kobo))}/year</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="caution">Caution fee (kobo)</Label>
              <Input id="caution" type="number" min={0} value={form.caution_fee_kobo} onChange={e => setForm(f => ({ ...f, caution_fee_kobo: e.target.value }))} disabled={saving} />
              {form.caution_fee_kobo && Number(form.caution_fee_kobo) > 0 && <p className="text-xs text-muted-foreground">= {koboToNaira(Number(form.caution_fee_kobo))}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="legal">Legal fee (kobo)</Label>
              <Input id="legal" type="number" min={0} value={form.legal_fee_kobo} onChange={e => setForm(f => ({ ...f, legal_fee_kobo: e.target.value }))} disabled={saving} />
              {form.legal_fee_kobo && Number(form.legal_fee_kobo) > 0 && <p className="text-xs text-muted-foreground">= {koboToNaira(Number(form.legal_fee_kobo))}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="available">Available from</Label>
            <Input id="available" type="date" value={form.available_from} onChange={e => setForm(f => ({ ...f, available_from: e.target.value }))} disabled={saving} />
          </div>

          <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground mb-1">Fee breakdown at booking time</p>
            <p>Rent, caution fee, and legal fee are set by you. The platform adds a 5.5% service fee and a 10% finding fee (where applicable) at booking — these are not editable.</p>
          </div>

          <div className="flex justify-end">
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Save changes
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Facilities */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><DoorOpen className="h-4 w-4" aria-hidden /> Unit facilities</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Input value={newFacility} onChange={e => setNewFacility(e.target.value)} placeholder="e.g. AC, Wardrobe, Bed" onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addFacility(); } }} />
            <Button onClick={addFacility} disabled={!newFacility.trim()}><Plus className="h-4 w-4" aria-hidden /></Button>
          </div>
          {facilities.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2">No facilities added yet.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {facilities.map(f => (
                <Badge key={f} variant="secondary" className="gap-1 pr-1">{f}<button onClick={() => removeFacility(f)} className="ml-1 rounded-full p-0.5 hover:bg-destructive/20" aria-label={`Remove ${f}`}><Trash2 className="h-3 w-3" aria-hidden /></button></Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Current occupants */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Users className="h-4 w-4" aria-hidden /> Current occupants</CardTitle></CardHeader>
        <CardContent>
          {occupants.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No one is currently checked in to this unit.</p>
          ) : (
            <div className="space-y-2">
              {occupants.map(o => (
                <div key={o.booking_id} className="flex items-center justify-between rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{o.student_name}</p>
                    {o.student_email && <p className="text-xs text-muted-foreground">{o.student_email}</p>}
                    <p className="text-xs text-muted-foreground">{o.reference}</p>
                  </div>
                  <Badge>{o.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
