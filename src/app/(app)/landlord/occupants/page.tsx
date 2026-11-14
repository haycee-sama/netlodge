"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Home, Users, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface PropertyOccupancy {
  id: string;
  name: string;
  slug: string;
  status: string;
}

interface OccupantInfo {
  booking_id: string;
  reference: string;
  student_id: string;
  check_in_date: string;
  check_out_date: string | null;
  status: string;
}

export default function LandlordOccupantsPage() {
  const [properties, setProperties] = React.useState<PropertyOccupancy[]>([]);
  const [occupants, setOccupants] = React.useState<Record<string, OccupantInfo[]>>({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/landlord/properties?limit=50", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyOccupancy[]; error?: { message?: string } } | null;
      if (!res.ok) { setError(json?.error?.message ?? `HTTP ${res.status}`); setLoading(false); return; }
      const props = json?.data ?? [];
      setProperties(props);
      // Fetch bookings (which include occupant info) for each property
      const occMap: Record<string, OccupantInfo[]> = {};
      await Promise.all(
        props.map(async (p) => {
          const bres = await fetch(`/api/v1/landlord/bookings?property_id=${p.id}&limit=50`, { credentials: "include", headers: { Accept: "application/json" } });
          const bjson = (await bres.json().catch(() => null)) as { data?: OccupantInfo[] } | null;
          // Filter to current occupants (checked_in or occupied)
          occMap[p.id] = (bjson?.data ?? []).filter((b) => b.status === "checked_in" || b.status === "occupied");
        }),
      );
      setOccupants(occMap);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const totalOccupants = Object.values(occupants).reduce((sum, occ) => sum + occ.length, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Landlord"
        title="Occupants"
        description="Current occupants across all your properties."
        actions={<Button size="sm" variant="ghost" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>}
      />

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : totalOccupants === 0 ? (
        <EmptyState icon={<Users className="h-5 w-5" aria-hidden />} title="No current occupants" description="Checked-in or occupied bookings will appear here." />
      ) : (
        <div className="space-y-6">
          {properties.map((p) => {
            const occ = occupants[p.id] ?? [];
            if (occ.length === 0) return null;
            return (
              <div key={p.id} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <Home className="h-5 w-5 text-muted-foreground" aria-hidden />
                    {p.name}
                  </h2>
                  <Button asChild size="sm" variant="ghost"><Link href={`/landlord/properties/${p.id}`}>Manage property</Link></Button>
                </div>
                <div className="space-y-2">
                  {occ.map((o) => (
                    <Card key={o.booking_id}>
                      <CardContent className="flex items-center justify-between gap-3 p-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="truncate text-sm font-medium">{o.reference}</p>
                          <p className="text-xs text-muted-foreground">
                            Student {o.student_id.slice(0, 8)} · Checked in {new Date(o.check_in_date).toLocaleDateString()}
                            {o.check_out_date && ` → ${new Date(o.check_out_date).toLocaleDateString()}`}
                          </p>
                        </div>
                        <Badge variant={o.status === "occupied" ? "default" : "secondary"}>{o.status.replace(/_/g, " ")}</Badge>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
