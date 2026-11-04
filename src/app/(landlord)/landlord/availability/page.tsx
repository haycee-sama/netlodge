"use client";

import * as React from "react";
import Link from "next/link";
import { Calendar, Loader2, DoorOpen, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { RoomStatusBadge } from "@/components/shared/status-badges";
import { useAuth } from "@/lib/auth/auth-context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn } from "@/lib/utils/format";
import { sanitizeError } from "@/lib/utils/error-sanitize";

const PAGE_SIZE = 20;

export default function AvailabilityPage() {
  const { session } = useAuth();
  const [units, setUnits] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const isSupabaseAuth = session?.authenticated === true;
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    if (!isSupabaseAuth || !session?.userId) { setLoading(false); return; }
    const supabase = createClient();
    supabase
      .from("properties")
      .select("id")
      .eq("landlord_id", session.userId)
      .then(({ data: myProperties }) => {
        const propertyIds = (myProperties ?? []).map(p => p.id);
        if (propertyIds.length === 0) { setUnits([]); setLoading(false); return; }
        supabase
          .from("rentable_units")
          .select(`id, identifier, status, annual_rent_kobo, properties!inner(name)`)
          .in("property_id", propertyIds)
          .order("status", { ascending: true })
          .order("identifier")
          .then(({ data, error }) => {
            if (error) setError(sanitizeError(error));
            else setUnits(data ?? []);
            setLoading(false);
          });
      });
  }, [isSupabaseAuth, session]);

  const filtered = React.useMemo(() => {
    let result = [...units];
    if (q) { const ql = q.toLowerCase(); result = result.filter(u => `${u.identifier} ${u.properties?.name ?? ""}`.toLowerCase().includes(ql)); }
    if (statusFilter !== "all") result = result.filter(u => u.status === statusFilter);
    return result;
  }, [units, q, statusFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  React.useEffect(() => { setPage(1); }, [q, statusFilter]);

  const available = units.filter(u => u.status === "available");
  const held = units.filter(u => u.status === "held");
  const occupied = units.filter(u => u.status === "occupied");
  const maintenance = units.filter(u => u.status === "maintenance");

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><PageHeader title="Availability" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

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
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search by unit or property…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All status</SelectItem>
                <SelectItem value="available">Available</SelectItem>
                <SelectItem value="held">Held</SelectItem>
                <SelectItem value="occupied">Occupied</SelectItem>
                <SelectItem value="maintenance">Maintenance</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {paged.length === 0 ? <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No units match your filters.</CardContent></Card> : (
            <Card><CardContent className="p-0">
              <ul className="divide-y divide-border">
                {paged.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-1"><div className="flex items-center gap-2"><p className="font-medium">Unit {u.identifier}</p><RoomStatusBadge status={u.status} /></div><p className="text-xs text-muted-foreground">{u.properties?.name ?? "—"} · {formatNgn(u.annual_rent_kobo)}/yr</p></div>
                  </li>
                ))}
              </ul>
            </CardContent></Card>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft className="mr-1 h-3.5 w-3.5" /> Prev</Button>
                <span className="flex items-center px-2 text-sm">{page} / {totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next <ChevronRight className="ml-1 h-3.5 w-3.5" /></Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
