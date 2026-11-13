"use client";
import * as React from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, ArrowLeft, Building2, DoorOpen, Home, MapPin, FileText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";

interface PropertyDetail {
  id: string; name: string; description: string | null; property_type: string;
  status: string; address: string | null; house_rules: string | null;
  contact_phone: string | null; published_at: string | null;
  universities: { name: string } | null; cities: { name: string } | null; states: { name: string } | null;
}

interface Unit {
  id: string; name: string; unit_type: string; status: string; capacity: number;
  rent_kobo: number; caution_fee_kobo: number; legal_fee_kobo: number; available_from: string | null;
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
    verified: "default", rejected: "destructive", archived: "secondary", suspended: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

function unitStatusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    available: "default", held: "outline", maintenance: "destructive", off_market: "secondary",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function AgentPropertyDetailPage() {
  const params = useParams<{ id: string }>();
  const propertyId = params.id;
  const [property, setProperty] = React.useState<PropertyDetail | null>(null);
  const [units, setUnits] = React.useState<Unit[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const [propRes, unitsRes] = await Promise.all([
          fetch(`/api/v1/agent/properties/${propertyId}`, { credentials: "include", headers: { Accept: "application/json" } }),
          fetch(`/api/v1/agent/properties/${propertyId}/units`, { credentials: "include", headers: { Accept: "application/json" } }),
        ]);
        const propJson = (await propRes.json().catch(() => null)) as { data?: PropertyDetail; error?: { message?: string } } | null;
        const unitsJson = (await unitsRes.json().catch(() => null)) as { data?: Unit[] } | null;
        if (!propRes.ok) setError(propJson?.error?.message ?? `HTTP ${propRes.status}`);
        else { setProperty(propJson?.data ?? null); setUnits(unitsJson?.data ?? []); }
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, [propertyId]);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  if (error) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to properties</Link>
      <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
    </div>
  );

  if (!property) return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to properties</Link>
      <Card><CardContent className="p-6 text-sm text-muted-foreground">Property not found.</CardContent></Card>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link href="/agent/properties" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-1 h-3 w-3" aria-hidden /> Back to properties</Link>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{property.name}</h1>
          {statusBadge(property.status)}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Home className="h-4 w-4" aria-hidden /> Property info</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p><span className="text-muted-foreground">Type:</span> {property.property_type.replace(/_/g, " ")}</p>
            {property.address && <p className="flex items-center gap-1"><MapPin className="h-3 w-3 text-muted-foreground" aria-hidden /> {property.address}</p>}
            {property.cities?.name && <p><span className="text-muted-foreground">City:</span> {property.cities.name}</p>}
            {property.universities?.name && <p><span className="text-muted-foreground">University:</span> {property.universities.name}</p>}
            {property.contact_phone && <p><span className="text-muted-foreground">Contact:</span> {property.contact_phone}</p>}
          </CardContent>
        </Card>
        {property.description && (
          <Card>
            <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><FileText className="h-4 w-4" aria-hidden /> Description</CardTitle></CardHeader>
            <CardContent><p className="text-sm text-muted-foreground">{property.description}</p></CardContent>
          </Card>
        )}
      </div>

      {property.house_rules && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-sm">House rules</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground whitespace-pre-line">{property.house_rules}</p></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><DoorOpen className="h-4 w-4" aria-hidden /> Units ({units.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {units.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No units in this property.</p>
          ) : (
            <div className="space-y-2">
              {units.map(u => (
                <div key={u.id} className="flex items-center justify-between rounded-lg border p-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{u.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {UNIT_TYPE_LABELS[u.unit_type] ?? u.unit_type} &middot; Cap {u.capacity} &middot; {koboToNaira(u.rent_kobo)}/yr
                    </p>
                  </div>
                  {unitStatusBadge(u.status)}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
