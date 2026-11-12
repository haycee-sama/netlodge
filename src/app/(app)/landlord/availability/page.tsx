"use client";
import * as React from "react";
import { Loader2, AlertCircle, DoorOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface PropertyRow {
  property_id: string;
  property: { id: string; name: string; status: string } | null;
}

interface Unit {
  id: string;
  name: string;
  unit_type: string;
  status: string;
  capacity: number;
  rent_kobo: number;
  available_from: string | null;
}

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    available: "default", held: "outline", maintenance: "destructive", off_market: "secondary",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

const UNIT_TYPE_LABELS: Record<string, string> = {
  single_room: "Single room", self_contain: "Self-contain", shared_room: "Shared room",
  bed_space: "Bed space", apartment: "Apartment", studio: "Studio",
};

function koboToNaira(k: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(k / 100);
}

export default function LandlordAvailabilityPage() {
  const [properties, setProperties] = React.useState<PropertyRow[]>([]);
  const [unitsByProperty, setUnitsByProperty] = React.useState<Record<string, Unit[]>>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/properties?per_page=50", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: PropertyRow[]; error?: { message?: string } } | null;
        if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); setLoading(false); return; }
        const props = json?.data ?? [];
        setProperties(props);

        // Fetch units for each property in parallel
        const unitResults = await Promise.all(
          props.map(async p => {
            const uRes = await fetch(`/api/v1/landlord/properties/${p.property_id}/units`, { credentials: "include", headers: { Accept: "application/json" } });
            const uJson = (await uRes.json().catch(() => null)) as { data?: Unit[] } | null;
            return { propertyId: p.property_id, units: uJson?.data ?? [] };
          })
        );
        const map: Record<string, Unit[]> = {};
        for (const r of unitResults) map[r.propertyId] = r.units;
        setUnitsByProperty(map);
      } catch { setError("Network error"); }
      setLoading(false);
    })();
  }, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  const allUnits = Object.values(unitsByProperty).flat();
  const availableCount = allUnits.filter(u => u.status === "available").length;
  const totalCount = allUnits.length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Availability" title="Unit availability" description="Overview of unit status across all your properties." />

      {error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : properties.length === 0 ? (
        <EmptyState icon={<DoorOpen className="h-5 w-5" aria-hidden />} title="No properties" description="Add a property to manage unit availability." />
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-3 gap-3">
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Total units</p><p className="text-lg font-bold">{totalCount}</p></CardContent></Card>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Available</p><p className="text-lg font-bold text-green-600">{availableCount}</p></CardContent></Card>
            <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Unavailable</p><p className="text-lg font-bold text-muted-foreground">{totalCount - availableCount}</p></CardContent></Card>
          </div>

          {/* Per-property unit lists */}
          {properties.map(p => {
            const units = unitsByProperty[p.property_id] ?? [];
            if (units.length === 0) return null;
            return (
              <Card key={p.property_id}>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{p.property?.name ?? "Unknown"}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {units.map(u => (
                    <div key={u.id} className="flex items-center justify-between gap-3 rounded-lg border p-2">
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium">{u.name}</p>
                        <p className="text-xs text-muted-foreground">{UNIT_TYPE_LABELS[u.unit_type] ?? u.unit_type} &middot; {koboToNaira(u.rent_kobo)}/yr</p>
                      </div>
                      {statusBadge(u.status)}
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
