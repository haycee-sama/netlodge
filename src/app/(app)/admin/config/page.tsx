"use client";

/**
 * NetLodge — Phase 13 platform configuration management.
 *
 * Super admin can view, create drafts, submit for approval, approve,
 * reject, and activate configuration changes. Financial settings
 * require maker-checker (creator cannot approve their own change).
 */
import * as React from "react";
import { Loader2, AlertCircle, Settings, Plus, Check, X, Clock, ArrowUp } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AdminPageHeader as PageHeader } from "@/components/admin/admin-page-components";
import { toast } from "sonner";

interface ConfigDef {
  key: string;
  category: string;
  value_type: string;
  description: string;
  default_value: unknown;
  validation_rules: Record<string, unknown>;
  requires_approval: boolean;
  requires_effective_date: boolean;
  can_edit_in_production: boolean;
  unit: string | null;
  active_value: { value: unknown; version_number: number; effective_from: string; created_by: string; approved_by: string | null; approved_at: string | null; change_reason: string } | null;
  pending_version: { id: string; version_number: number; value: unknown; status: string; effective_from: string; change_reason: string; created_by: string; submitted_at: string | null } | null;
}

function statusBadge(s: string) {
  const v = s === "active" ? "default" : s === "pending_approval" ? "secondary" : s === "rejected" ? "destructive" : "outline";
  return <Badge variant={v as "default" | "secondary" | "outline" | "destructive"}>{s.replace(/_/g, " ")}</Badge>;
}

function formatValue(v: unknown, type: string) {
  if (v === null || v === undefined) return "—";
  if (type === "boolean") return v === true ? "true" : "false";
  if (type === "number") return String(Number(v).toFixed(4));
  return JSON.stringify(v);
}

export default function ConfigPage() {
  const [configs, setConfigs] = React.useState<ConfigDef[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = React.useState("");
  const [editTarget, setEditTarget] = React.useState<ConfigDef | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams();
      if (categoryFilter) params.set("category", categoryFilter);
      const res = await fetch(`/api/v1/admin/config?${params}`, { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: ConfigDef[]; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setConfigs(json?.data ?? []);
    } catch { setError("Network error"); }
    setLoading(false);
  }, [categoryFilter]);

  React.useEffect(() => { load(); }, [load]);

  const pendingCount = configs.filter(c => c.pending_version).length;
  const activeCount = configs.filter(c => c.active_value).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader eyebrow="Admin" title="Platform configuration" description="Manage approved platform settings. Financial changes require maker-checker approval." />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><p className="text-2xl font-bold">{configs.length}</p><p className="text-xs text-muted-foreground">Total settings</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-2xl font-bold">{activeCount}</p><p className="text-xs text-muted-foreground">Active</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-2xl font-bold">{pendingCount}</p><p className="text-xs text-muted-foreground">Pending changes</p></CardContent></Card>
      </div>

      <div className="flex items-center gap-2">
        <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="rounded border border-input bg-background px-2 py-1 text-sm">
          <option value="">All categories</option>
          <option value="financial">Financial</option>
          <option value="booking">Booking</option>
          <option value="platform">Platform</option>
          <option value="notification">Notification</option>
          <option value="operational">Operational</option>
          <option value="feature_flag">Feature flags</option>
        </select>
        <Button variant="ghost" size="sm" onClick={load} disabled={loading}>Refresh</Button>
      </div>

      {loading ? <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div> :
       error ? <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card> :
       <div className="space-y-3">
         {configs.map(c => (
           <Card key={c.key}>
             <CardContent className="space-y-2 p-4">
               <div className="flex items-start justify-between gap-3">
                 <div className="min-w-0 flex-1">
                   <div className="flex items-center gap-2">
                     <code className="text-sm font-mono font-medium">{c.key}</code>
                     <Badge variant="outline">{c.category}</Badge>
                     {c.requires_approval ? <Badge variant="secondary">approval required</Badge> : null}
                   </div>
                   <p className="mt-1 text-xs text-muted-foreground">{c.description}</p>
                 </div>
               </div>
               <div className="grid gap-2 sm:grid-cols-2">
                 <div className="rounded-lg bg-muted/40 p-2">
                   <p className="text-xs font-semibold text-muted-foreground">Active value (v{c.active_value?.version_number ?? 0})</p>
                   <p className="mt-1 text-sm font-mono">{formatValue(c.active_value?.value ?? c.default_value, c.value_type)}</p>
                   {c.active_value ? <p className="mt-1 text-xs text-muted-foreground">Since {new Date(c.active_value.effective_from).toLocaleDateString()}</p> : null}
                 </div>
                 {c.pending_version ? (
                   <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2">
                     <div className="flex items-center justify-between">
                       <p className="text-xs font-semibold text-muted-foreground">Pending (v{c.pending_version.version_number})</p>
                       {statusBadge(c.pending_version.status)}
                     </div>
                     <p className="mt-1 text-sm font-mono">{formatValue(c.pending_version.value, c.value_type)}</p>
                     <p className="mt-1 text-xs text-muted-foreground">{c.pending_version.change_reason}</p>
                   </div>
                 ) : null}
               </div>
               <div className="flex justify-end gap-2">
                 {c.pending_version ? (
                   <>
                     {c.pending_version.status === "draft" ? (
                       <Button size="sm" variant="outline" onClick={() => submitVersion(c.pending_version!.id)}>Submit for approval</Button>
                     ) : null}
                     {c.pending_version.status === "pending_approval" ? (
                       <>
                         <Button size="sm" variant="outline" onClick={() => approveVersion(c.pending_version!.id, c)}><Check className="mr-1 h-4 w-4" aria-hidden /> Approve</Button>
                         <Button size="sm" variant="outline" onClick={() => rejectVersion(c.pending_version!.id)}><X className="mr-1 h-4 w-4" aria-hidden /> Reject</Button>
                       </>
                     ) : null}
                     {c.pending_version.status === "approved" ? (
                       <Button size="sm" variant="outline" onClick={() => activateVersion(c.pending_version!.id)}><ArrowUp className="mr-1 h-4 w-4" aria-hidden /> Activate</Button>
                     ) : null}
                   </>
                 ) : null}
                 {!c.pending_version && c.can_edit_in_production ? (
                   <Button size="sm" variant="outline" onClick={() => setEditTarget(c)}><Plus className="mr-1 h-4 w-4" aria-hidden /> New change</Button>
                 ) : null}
               </div>
             </CardContent>
           </Card>
         ))}
       </div>}

      {editTarget ? (
        <EditDialog config={editTarget} onClose={() => setEditTarget(null)} onDone={() => { setEditTarget(null); load(); }} />
      ) : null}
    </div>
  );

  async function submitVersion(id: string) {
    const res = await fetch(`/api/v1/admin/config/versions/${id}/submit`, { method: "POST", credentials: "include" });
    if (res.ok) { toast.success("Submitted for approval"); load(); }
    else { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Failed", { description: j?.error?.message }); }
  }

  async function approveVersion(id: string, config: ConfigDef) {
    // Check maker-checker: if the pending version was created by the current
    // user AND requires approval, the RPC will reject the self-approval.
    const res = await fetch(`/api/v1/admin/config/versions/${id}/approve`, { method: "POST", credentials: "include" });
    if (res.ok) { toast.success("Approved and activated"); load(); }
    else {
      const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
      toast.error("Cannot approve", { description: j?.error?.message ?? "Maker-checker: you cannot approve your own change" });
    }
  }

  async function rejectVersion(id: string) {
    const reason = window.prompt("Rejection reason (min 10 characters):");
    if (!reason || reason.trim().length < 10) { if (reason !== null) toast.error("Reason must be at least 10 characters"); return; }
    const res = await fetch(`/api/v1/admin/config/versions/${id}/reject`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rejection_reason: reason.trim() }) });
    if (res.ok) { toast.success("Rejected"); load(); }
    else { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Failed", { description: j?.error?.message }); }
  }

  async function activateVersion(id: string) {
    const res = await fetch(`/api/v1/admin/config/versions/${id}/activate`, { method: "POST", credentials: "include" });
    if (res.ok) { toast.success("Activated"); load(); }
    else { const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null; toast.error("Failed", { description: j?.error?.message }); }
  }
}

function EditDialog({ config, onClose, onDone }: { config: ConfigDef; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [effectiveFrom, setEffectiveFrom] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Initialize value from current active value
  React.useEffect(() => {
    const currentVal = config.active_value?.value ?? config.default_value;
    if (config.value_type === "boolean") {
      setValue(currentVal === true ? "true" : "false");
    } else if (config.value_type === "number") {
      setValue(String(currentVal));
    } else {
      setValue(typeof currentVal === "string" ? currentVal.replace(/^"|"$/g, "") : JSON.stringify(currentVal));
    }
  }, [config]);

  async function submit() {
    if (reason.trim().length < 10) { setError("Change reason must be at least 10 characters"); return; }
    setSubmitting(true); setError(null);
    try {
      // Convert value based on type
      let jsonValue: unknown;
      if (config.value_type === "number") {
        const n = Number(value);
        if (!Number.isFinite(n)) { setError("Invalid number"); setSubmitting(false); return; }
        // Validate range
        const rules = config.validation_rules as { min?: number; max?: number };
        if (rules.min !== undefined && n < rules.min) { setError(`Value must be >= ${rules.min}`); setSubmitting(false); return; }
        if (rules.max !== undefined && n > rules.max) { setError(`Value must be <= ${rules.max}`); setSubmitting(false); return; }
        jsonValue = n;
      } else if (config.value_type === "integer") {
        const n = parseInt(value, 10);
        if (!Number.isInteger(n)) { setError("Invalid integer"); setSubmitting(false); return; }
        const rules = config.validation_rules as { min?: number; max?: number };
        if (rules.min !== undefined && n < rules.min) { setError(`Value must be >= ${rules.min}`); setSubmitting(false); return; }
        if (rules.max !== undefined && n > rules.max) { setError(`Value must be <= ${rules.max}`); setSubmitting(false); return; }
        jsonValue = n;
      } else if (config.value_type === "boolean") {
        jsonValue = value === "true";
      } else {
        jsonValue = value;
      }

      const body: Record<string, unknown> = {
        config_key: config.key,
        value: jsonValue,
        change_reason: reason.trim(),
      };
      if (effectiveFrom) body.effective_from = new Date(effectiveFrom).toISOString();

      const res = await fetch("/api/v1/admin/config", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(()=>null)) as { error?: { message?: string } } | null;
        setError(j?.error?.message ?? "Could not create draft");
      } else {
        toast.success("Draft created");
        onDone();
      }
    } catch { setError("Network error"); }
    setSubmitting(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <Card className="w-full max-w-lg">
        <CardContent className="space-y-4 p-6">
          <div>
            <p className="text-sm font-semibold">{config.key}</p>
            <p className="text-xs text-muted-foreground">{config.description}</p>
            {config.requires_approval ? <Badge variant="secondary" className="mt-1">Approval required</Badge> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="config-value">New value ({config.value_type}{config.unit ? ` in ${config.unit}` : ""})</Label>
            {config.value_type === "boolean" ? (
              <select id="config-value" value={value} onChange={e => setValue(e.target.value)} disabled={submitting} className="w-full rounded border border-input bg-background px-3 py-2 text-sm">
                <option value="true">true</option>
                <option value="false">false</option>
              </select>
            ) : (
              <Input id="config-value" value={value} onChange={e => setValue(e.target.value)} disabled={submitting} />
            )}
            {config.value_type === "number" || config.value_type === "integer" ? (
              <p className="text-xs text-muted-foreground">
                Range: {(config.validation_rules as { min?: number; max?: number }).min ?? "—"} to {(config.validation_rules as { min?: number; max?: number }).max ?? "—"}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="config-reason">Change reason (min 10 characters)</Label>
            <Textarea id="config-reason" value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={2000} placeholder="Explain why this configuration change is needed." disabled={submitting} />
          </div>
          {config.requires_effective_date ? (
            <div className="space-y-1.5">
              <Label htmlFor="config-effective">Effective from (optional — leave empty for immediate)</Label>
              <Input id="config-effective" type="datetime-local" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} disabled={submitting} />
            </div>
          ) : null}
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
            <Button onClick={submit} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
              Create draft
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
