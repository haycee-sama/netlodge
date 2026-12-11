"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Search, Building2, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";

interface PropertyRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  verification_status: string;
  is_premium: boolean;
  premium_placement_starts_at: string | null;
  premium_placement_ends_at: string | null;
  property_type: string;
  created_at: string;
  property_ownerships?: { landlord_user_id: string; is_primary_owner: boolean } | { landlord_user_id: string; is_primary_owner: boolean }[] | null;
}

const STATUS_COLORS: Record<string, string> = {
  published: "default",
  draft: "secondary",
  pending_verification: "secondary",
  verified: "default",
  rejected: "destructive",
  suspended: "destructive",
  archived: "secondary",
  unpublished: "secondary",
};

export default function AdminPropertiesPage() {
  const [properties, setProperties] = React.useState<PropertyRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [premiumSavingId, setPremiumSavingId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      params.set("limit", "50");
      const res = await fetch(`/api/v1/admin/properties?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyRow[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setProperties(json?.data ?? []);
    } catch {
      setError("Network error");
    }
    setLoading(false);
  }, [search, statusFilter]);

  React.useEffect(() => { load(); }, [load]);

  const togglePremium = async (property: PropertyRow) => {
    setPremiumSavingId(property.id);
    setError(null);
    try {
      const enabled = !property.is_premium;
      const now = new Date();
      const endsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const response = await fetch(`/api/v1/admin/properties/${property.id}/premium`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(enabled
          ? { enabled: true, startsAt: now.toISOString(), endsAt: endsAt.toISOString() }
          : { enabled: false }),
      });
      const json = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      if (!response.ok) {
        setError(json?.error?.message ?? `Could not update premium placement (HTTP ${response.status})`);
      } else {
        await load();
      }
    } catch {
      setError("Network error while updating premium placement");
    } finally {
      setPremiumSavingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Admin" title="Properties" description="Browse and monitor all properties on the platform." />

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input placeholder="Search by name or slug..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-input bg-background px-3 py-2 text-sm">
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="pending_verification">Pending verification</option>
          <option value="verified">Verified</option>
          <option value="suspended">Suspended</option>
          <option value="archived">Archived</option>
        </select>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error}
        </CardContent></Card>
      ) : properties.length === 0 ? (
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          <Building2 className="mx-auto mb-2 h-8 w-8 opacity-50" aria-hidden />
          No properties found.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {properties.map((p) => {
            const owners = p.property_ownerships ? (Array.isArray(p.property_ownerships) ? p.property_ownerships : [p.property_ownerships]) : [];
            return (
              <Card key={p.id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <Badge variant={(STATUS_COLORS[p.status] as any) ?? "secondary"}>{p.status}</Badge>
                      {p.verification_status && p.verification_status !== "not_submitted" && (
                        <Badge variant="outline">{p.verification_status}</Badge>
                      )}
                      {p.is_premium && <Badge variant="secondary">Premium</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {p.property_type.replace(/_/g, " ")} · {p.slug} · {new Date(p.created_at).toLocaleDateString()}
                      {owners.length > 0 && ` · ${owners.length} owner(s)`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant={p.is_premium ? "secondary" : "outline"}
                      disabled={premiumSavingId === p.id || (!p.is_premium && (p.status !== "published" || p.verification_status !== "approved"))}
                      onClick={() => togglePremium(p)}
                    >
                      {premiumSavingId === p.id ? "Saving…" : p.is_premium ? "Remove premium" : "Promote for 30 days"}
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/properties/${p.slug}`}>View</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
