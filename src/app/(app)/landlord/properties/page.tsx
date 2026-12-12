"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Building2, Plus, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { WorkspaceLoadingScreen } from "@/components/shared/workspace-loading-screen";
import { toast } from "sonner";

interface PropertyRow {
  property_id: string;
  ownership_share: number | null;
  is_primary_owner: boolean | null;
  assigned_at: string;
  property: {
    id: string;
    name: string;
    property_type: string;
    status: string;
    published_at: string | null;
    address: string | null;
    universities: { name: string } | null;
    cities: { name: string } | null;
  } | null;
}

const PROPERTY_TYPES = [
  { value: "hostel_block", label: "Hostel block" },
  { value: "apartment_building", label: "Apartment building" },
  { value: "terrace_house", label: "Terrace house" },
  { value: "detached_house", label: "Detached house" },
  { value: "self_contain_block", label: "Self-contain block" },
  { value: "shared_house", label: "Shared house" },
] as const;

function statusBadge(s: string) {
  const v = s === "published" ? "default" : s === "draft" ? "secondary" : s === "pending_verification" ? "outline" : "destructive";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}

export default function LandlordPropertiesPage() {
  const [rows, setRows] = React.useState<PropertyRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  // Create-property dialog state
  const [createOpen, setCreateOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    property_type: "" as string,
    address: "",
    description: "",
    contact_phone: "",
  });

  async function loadProperties() {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/landlord/properties", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: PropertyRow[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else { setRows(json?.data ?? []); setError(null); }
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadProperties(); }, [reloadKey]);

  async function createProperty() {
    if (!form.name.trim()) { toast.error("Name is required"); return; }
    if (!form.property_type) { toast.error("Property type is required"); return; }
    setCreating(true);
    try {
      const res = await fetch("/api/v1/landlord/properties", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          property_type: form.property_type,
          address: form.address.trim() || undefined,
          description: form.description.trim() || undefined,
          contact_phone: form.contact_phone.trim() || undefined,
        }),
      });
      if (res.ok) {
        toast.success("Property created", { description: "It is saved as a draft. You can add details and submit it for verification next." });
        setCreateOpen(false);
        setForm({ name: "", property_type: "", address: "", description: "", contact_phone: "" });
        loadProperties();
      } else {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error("Creation failed", { description: j?.error?.message });
      }
    } catch { toast.error("Network error"); }
    setCreating(false);
  }

  if (loading && rows.length === 0) return <WorkspaceLoadingScreen fullPage={false} message="Loading properties" />;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Properties"
        title="Your properties"
        description="Manage your listings."
        actions={<div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" aria-hidden />Refresh</Button><Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Add property</Button></div>}
      />

      {error && rows.length === 0 ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 text-sm sm:flex-row sm:items-center"><span className="flex items-center gap-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}</span><Button size="sm" variant="outline" onClick={() => setReloadKey(value => value + 1)}>Try again</Button></CardContent></Card>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" aria-hidden />}
          title="No properties yet"
          description="Create your first property listing to start receiving bookings."
          action={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" aria-hidden /> Add property</Button>}
        />
      ) : (
        <div className="space-y-3">
          {(loading || error) && <div role={error ? "alert" : "status"} className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground">{loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <AlertCircle className="h-3.5 w-3.5" aria-hidden />}{error ? `Showing the last successful property list. ${error}` : "Refreshing properties…"}{error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey(value => value + 1)}>Try again</Button> : null}</div>}
          {rows.map((row) => {
            const p = row.property;
            if (!p) return null;
            const location = [p.cities?.name, p.universities?.name].filter(Boolean).join(", ");
            return (
              <Card key={row.property_id}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{p.name}</span>
                      {statusBadge(p.status)}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {p.property_type.replace(/_/g, " ")}
                      {location && <span className="mx-1">&middot;</span>}
                      {location}
                    </p>
                    {p.address && <p className="text-xs text-muted-foreground truncate">{p.address}</p>}
                  </div>
                  <Button asChild size="sm" variant="ghost"><Link href={`/landlord/properties/${row.property_id}`}>Manage</Link></Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Property Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Create a new property</DialogTitle>
            <DialogDescription>
              Start with the basics. You can add photos, facilities, units and pricing after the property is created. It will be saved as a draft.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="prop-name">Property name *</Label>
              <Input id="prop-name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Royal Gardens Lodge" disabled={creating} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prop-type">Property type *</Label>
              <Select value={form.property_type} onValueChange={v => setForm(f => ({ ...f, property_type: v }))} disabled={creating}>
                <SelectTrigger id="prop-type"><SelectValue placeholder="Select type" /></SelectTrigger>
                <SelectContent>
                  {PROPERTY_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prop-address">Address (optional)</Label>
              <Input id="prop-address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} placeholder="Street address" disabled={creating} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prop-desc">Description (optional)</Label>
              <Textarea id="prop-desc" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Brief description of the property" rows={3} disabled={creating} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prop-phone">Contact phone (optional)</Label>
              <Input id="prop-phone" value={form.contact_phone} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} placeholder="+234..." disabled={creating} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={createProperty} disabled={creating}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Plus className="mr-2 h-4 w-4" aria-hidden />}
              Create property
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
