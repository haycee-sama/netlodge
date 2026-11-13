"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, ArrowLeft, DoorOpen } from "lucide-react";
import { formatNgn } from "@/lib/utils/format";
import { PageHeader } from "@/components/shared/page-components";

interface RoomData {
  id: string;
  identifier: string;
  slug: string;
  unit_type: string;
  status: string;
  annual_rent_kobo: number;
  caution_deposit_kobo: number;
  size_sqm: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  furnishing: string | null;
  properties: { id: string; name: string; slug: string; public_address_line: string | null; city: string };
}

export default function ComparePage() {
  const searchParams = useSearchParams();
  const idsParam = searchParams.get("ids") ?? "";
  const [rooms, setRooms] = React.useState<RoomData[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const ids = idsParam.split(",").filter(Boolean);
    if (ids.length < 2) {
      setError("At least 2 room IDs required for comparison");
      setLoading(false);
      return;
    }
    // Phase 1 fix: the original /api/rooms/compare endpoint never existed.
    // Fetch each unit individually via the public units API and assemble
    // the comparison client-side.
    Promise.all(
      ids.map(async (id) => {
        try {
          const res = await fetch(`/api/public/properties/all/units?id=${id}`);
          if (!res.ok) return null;
          const json = await res.json();
          return json.data ?? null;
        } catch { return null; }
      })
    ).then((results) => {
      const valid = results.filter(Boolean);
      if (valid.length < 2) {
        setError("Could not load enough rooms for comparison. Some units may no longer be available.");
      } else {
        setRooms(valid as RoomData[]);
      }
    }).catch(() => setError("Failed to load comparison data"))
      .finally(() => setLoading(false));
  }, [idsParam]);

  if (loading) {
    return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (error || rooms.length < 2) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 py-10">
        <PageHeader title="Room comparison" />
        <Card><CardContent className="p-8 text-center">
          <p className="text-sm text-muted-foreground mb-4">{error ?? "Not enough rooms to compare"}</p>
          <Button asChild><Link href="/search"><ArrowLeft className="mr-2 h-4 w-4" /> Back to search</Link></Button>
        </CardContent></Card>
      </div>
    );
  }

  const rows: { label: string; render: (r: RoomData) => React.ReactNode }[] = [
    { label: "Room", render: (r) => <span className="font-medium">{r.identifier}</span> },
    { label: "Property", render: (r) => r.properties?.name ?? "—" },
    { label: "Address", render: (r) => r.properties?.public_address_line ?? r.properties?.city ?? "—" },
    { label: "Annual rent", render: (r) => <span className="font-mono text-sm">{formatNgn(r.annual_rent_kobo)}</span> },
    { label: "Caution deposit", render: (r) => <span className="font-mono text-sm">{formatNgn(r.caution_deposit_kobo)}</span> },
    { label: "Unit type", render: (r) => <Badge variant="outline" className="text-xs capitalize">{r.unit_type?.replace(/_/g, " ")}</Badge> },
    { label: "Size", render: (r) => r.size_sqm ? `${r.size_sqm} sqm` : "—" },
    { label: "Bedrooms", render: (r) => r.bedrooms ?? "—" },
    { label: "Bathrooms", render: (r) => r.bathrooms ?? "—" },
    { label: "Furnishing", render: (r) => r.furnishing ? <Badge variant="outline" className="text-xs capitalize">{r.furnishing}</Badge> : "—" },
    { label: "Availability", render: (r) => <Badge variant={r.status === "available" ? "outline" : "secondary"} className="text-xs capitalize">{r.status}</Badge> },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 py-6">
      <PageHeader
        title="Room comparison"
        description={`Comparing ${rooms.length} rooms side by side`}
      />

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <th className="sticky left-0 z-10 min-w-[140px] bg-muted/30 p-4 text-left font-medium text-muted-foreground">Feature</th>
              {rooms.map((r) => (
                <th key={r.id} className="min-w-[200px] p-4 text-left">
                  <div className="flex items-center gap-2">
                    <DoorOpen className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{r.identifier}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{r.properties?.name}</p>
                  <Button asChild size="sm" variant="outline" className="mt-2 h-7 text-xs">
                    <Link href={`/rooms/${r.id}`}>View</Link>
                  </Button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.label} className={i % 2 === 0 ? "bg-card" : ""}>
                <td className="sticky left-0 z-10 min-w-[140px] bg-inherit p-4 font-medium text-muted-foreground">{row.label}</td>
                {rooms.map((r) => (
                  <td key={r.id} className="p-4">{row.render(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Button asChild variant="outline"><Link href="/search"><ArrowLeft className="mr-2 h-4 w-4" /> Back to search</Link></Button>
    </div>
  );
}
