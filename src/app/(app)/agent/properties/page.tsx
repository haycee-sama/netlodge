"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Building2, ChevronRight, MapPin, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";

interface PropertyItem {
  id: string;
  name: string;
  description: string | null;
  property_type: string;
  status: string;
  address: string | null;
  published_at: string | null;
  university: string | null;
  city: string | null;
}

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  hostel_block: "Hostel block", apartment_building: "Apartment building",
  terrace_house: "Terrace house", detached_house: "Detached house",
  self_contain_block: "Self-contain block", shared_house: "Shared house",
};

function statusBadge(s: string) {
  const map: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
    published: "default", draft: "secondary", pending_verification: "outline",
    verified: "default", rejected: "destructive", archived: "secondary", suspended: "destructive",
  };
  return <Badge variant={map[s] ?? "secondary"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function AgentPropertiesPage() {
  const [properties, setProperties] = React.useState<PropertyItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch("/api/v1/agent/properties", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: PropertyItem[]; error?: { message?: string } } | null;
        if (!active) return;
        if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
        else setProperties(Array.isArray(json?.data) ? json.data : []);
      } catch { if (active) setError("Network error"); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [reloadKey]);

  if (loading && properties.length === 0) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Properties" title="Assigned properties" description="Properties you are authorized to manage." actions={<Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button>} />
      {error && properties.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      ) : properties.length === 0 ? (
        <EmptyState icon={<Building2 className="h-5 w-5" aria-hidden />} title="No assigned properties" description="When a landlord assigns you to a property, it will appear here." />
      ) : (
        <div className="space-y-3">
          {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{error ? `Showing the last successful assigned-property list. ${error}` : "Refreshing assigned properties…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />}</div>}
          {properties.map(p => (
            <Link key={p.id} href={`/agent/properties/${p.id}`}>
              <Card className="transition-colors hover:bg-muted/30">
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.name}</span>
                      {statusBadge(p.status)}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {PROPERTY_TYPE_LABELS[p.property_type] ?? p.property_type.replace(/_/g, " ")}
                      {p.city && <span className="mx-1">&middot;</span>}
                      {p.city}
                    </p>
                    {p.address && <p className="text-xs text-muted-foreground flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden /> {p.address}</p>}
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
