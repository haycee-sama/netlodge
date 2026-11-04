"use client";

import * as React from "react";
import Link from "next/link";
import { Calendar, Loader2, DoorOpen } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { RoomStatusBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function AvailabilityPage() {
  const { session } = useAuth();
  const [units, setUnits] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth || !session?.userId) { setLoading(false); return; }
    const supabase = createClient();

    // CRITICAL: Filter by the landlord's own properties only.
    // Even though RLS enforces this, the admin RLS policy (is_admin())
    // bypasses the landlord filter — so an admin visiting this page
    // would see ALL landlords' units. We add an explicit application-level
    // filter to ensure only the current user's properties are shown.
    //
    // Step 1: Get the landlord's property IDs
    supabase
      .from("properties")
      .select("id")
      .eq("landlord_id", session.userId)
      .then(({ data: myProperties }) => {
        const propertyIds = (myProperties ?? []).map(p => p.id);
        if (propertyIds.length === 0) {
          setUnits([]);
          setLoading(false);
          return;
        }
        // Step 2: Get rentable_units for those properties only
        supabase
          .from("rentable_units")
          .select(`id, identifier, status, annual_rent_kobo, properties!inner(name)`)
          .in("property_id", propertyIds)
          .order("status", { ascending: true })
          .order("identifier")
          .then(({ data, error }) => {
            if (error) setError(error.message);
            else setUnits(data ?? []);
            setLoading(false);
          });
      });
  }, [isSupabaseAuth, session]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><PageHeader title="Availability" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const available = units.filter((u) => u.status === "available");
  const held = units.filter((u) => u.status === "held");
  const occupied = units.filter((u) => u.status === "occupied");
  const maintenance = units.filter((u) => u.status === "maintenance");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader eyebrow="Property management" title="Availability overview" description="Current status of all your rentable units across all properties." />
      <div className="grid gap-4 sm:grid-cols-4">
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Available</p><p className="text-2xl font-bold text-success">{available.length}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Held</p><p className="text-2xl font-bold text-warning-foreground">{held.length}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Occupied</p><p className="text-2xl font-bold">{occupied.length}</p></CardContent></Card>
        <Card><CardContent className="space-y-1 p-4"><p className="text-xs text-muted-foreground">Maintenance</p><p className="text-2xl font-bold text-destructive">{maintenance.length}</p></CardContent></Card>
      </div>
      {error ? <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card> : units.length === 0 ? (
        <EmptyState icon={<DoorOpen className="h-5 w-5" />} title="No units" description="Create rooms to manage availability." />
      ) : (
        <Card><CardContent className="p-0">
          <ul className="divide-y divide-border">
            {units.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 space-y-1"><div className="flex items-center gap-2"><p className="font-medium">Unit {u.identifier}</p><RoomStatusBadge status={u.status} /></div><p className="text-xs text-muted-foreground">{u.properties?.name ?? "—"} · {formatNgn(u.annual_rent_kobo)}/yr</p></div>
              </li>
            ))}
          </ul>
        </CardContent></Card>
      )}
    </div>
  );
}
