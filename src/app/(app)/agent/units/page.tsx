"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, BedDouble, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface PropertyWithUnits {
  id: string;
  name: string;
  slug: string;
  units?: { id: string; name: string; unit_type: string; status: string; rent_kobo: number }[];
}

function koboToNaira(k: number) { return (k / 100).toLocaleString("en-NG", { style: "currency", currency: "NGN" }); }

const UNIT_STATUS_COLORS: Record<string, string> = {
  available: "default",
  held: "secondary",
  occupied: "default",
  maintenance: "destructive",
  off_market: "secondary",
};

export default function AgentUnitsPage() {
  const [properties, setProperties] = React.useState<PropertyWithUnits[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/agent/properties?limit=50", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyWithUnits[]; error?: { message?: string } } | null;
      if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); setLoading(false); return; }
      const props = json?.data ?? [];
      // Fetch units for each property
      const withUnits = await Promise.all(
        props.map(async (p) => {
          const ures = await fetch(`/api/v1/agent/properties/${p.id}/units`, { credentials: "include", headers: { Accept: "application/json" } });
          const ujson = (await ures.json().catch(() => null)) as { data?: PropertyWithUnits["units"] } | null;
          return { ...p, units: ujson?.data ?? [] };
        }),
      );
      setProperties(withUnits);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const totalUnits = properties.reduce((sum, p) => sum + (p.units?.length ?? 0), 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Agent"
        title="Assigned units"
        description="Browse units across all properties assigned to you."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : totalUnits === 0 ? (
        <EmptyState icon={<BedDouble className="h-5 w-5" aria-hidden />} title="No units available" description="Units for your assigned properties will appear here." />
      ) : (
        <div className="space-y-6">
          {properties.map((p) => (
            <div key={p.id} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">{p.name}</h2>
                <Button asChild size="sm" variant="ghost"><Link href={`/properties/${p.slug}`}>View property</Link></Button>
              </div>
              {p.units && p.units.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {p.units.map((u) => (
                    <Card key={u.id}>
                      <CardContent className="space-y-2 p-4">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-medium">{u.name}</p>
                          <Badge variant={(UNIT_STATUS_COLORS[u.status] as any) ?? "secondary"}>{u.status.replace(/_/g, " ")}</Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">{u.unit_type.replace(/_/g, " ")}</p>
                        <p className="text-sm font-medium text-primary">{koboToNaira(u.rent_kobo)}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <Card><CardContent className="p-4 text-sm text-muted-foreground">No units in this property.</CardContent></Card>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
