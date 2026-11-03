"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth/auth-context";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import {
  Loader2, Lock, Pencil, Clock, CheckCircle2, XCircle, AlertTriangle,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-components";

interface SettingRow {
  id: string;
  key: string;
  label: string;
  description: string;
  type: string;
  value: string;
  is_sensitive: boolean;
  unit: string | null;
  category: string;
  requires_reauth: boolean;
  updated_at: string;
}

interface SettingChangeRow {
  id: string;
  setting_key: string;
  old_value: string;
  new_value: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "applied" | "failed";
  submitted_by: string;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  applied_at: string | null;
  requires_dual_approval: boolean;
  created_at: string;
  updated_at: string;
}

const CATEGORY_ORDER = [
  "commission", "booking", "verification", "support", "payments", "operations", "security",
];

export default function AdminSettingsPage() {
  const { session } = useAuth();
  const [rows, setRows] = React.useState<SettingRow[]>([]);
  const [changes, setChanges] = React.useState<SettingChangeRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [changesLoading, setChangesLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [editTarget, setEditTarget] = React.useState<SettingRow | null>(null);
  const [newValue, setNewValue] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const isSupabaseAuth = session?.authenticated === true;

  const fetchSettings = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/admin/settings", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) { setError(data.error || `Failed (${res.status})`); setRows([]); }
      else { setRows(data.items ?? []); }
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [isSupabaseAuth]);

  const fetchChanges = React.useCallback(async () => {
    if (!isSupabaseAuth) { setChangesLoading(false); return; }
    setChangesLoading(true);
    try {
      const res = await fetch("/api/admin/settings/changes?status=pending&limit=20", { credentials: "include" });
      const data = await res.json();
      if (res.ok) setChanges(data.items ?? []);
    } catch (e) {
      // silent — pending changes section just won't render
    } finally { setChangesLoading(false); }
  }, [isSupabaseAuth]);

  React.useEffect(() => {
    fetchSettings();
    fetchChanges();
  }, [fetchSettings, fetchChanges]);

  const filtered = React.useMemo(() => {
    if (!q) return rows;
    const needle = q.toLowerCase();
    return rows.filter((r) =>
      r.key.toLowerCase().includes(needle) ||
      r.label.toLowerCase().includes(needle) ||
      r.category.toLowerCase().includes(needle),
    );
  }, [rows, q]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, SettingRow[]>();
    for (const r of filtered) {
      const list = map.get(r.category) ?? [];
      list.push(r);
      map.set(r.category, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ai = CATEGORY_ORDER.indexOf(a);
      const bi = CATEGORY_ORDER.indexOf(b);
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    });
  }, [filtered]);

  function openEdit(setting: SettingRow) {
    setEditTarget(setting);
    setNewValue(setting.is_sensitive ? "" : setting.value);
    setReason("");
    setCurrentPassword("");
  }

  async function handleSubmitChange() {
    if (!editTarget) return;
    if (!newValue.trim()) { toast.error("New value is required"); return; }
    if (reason.trim().length < 10) { toast.error("Reason must be at least 10 characters"); return; }
    if (!currentPassword) { toast.error("Current password is required for reauthentication"); return; }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/settings/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          settingKey: editTarget.key,
          newValue: newValue.trim(),
          reason: reason.trim(),
          currentPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || `Failed (${res.status})`);
        return;
      }
      toast.success("Change submitted", {
        description: editTarget.requires_reauth
          ? "High-impact change — a different super_admin must approve it before it's applied."
          : "Change recorded and pending review.",
      });
      setEditTarget(null);
      setNewValue("");
      setReason("");
      setCurrentPassword("");
      fetchChanges();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApprove(changeId: string) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/settings/changes/${changeId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || `Failed (${res.status})`); return; }
      toast.success("Change approved and applied");
      fetchChanges();
      fetchSettings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject(changeId: string) {
    const reviewNotes = prompt("Why are you rejecting this change? (required)");
    if (!reviewNotes || !reviewNotes.trim()) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/settings/changes/${changeId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reviewNotes: reviewNotes.trim() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || `Failed (${res.status})`); return; }
      toast.success("Change rejected");
      fetchChanges();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Network error");
    } finally {
      setSubmitting(false);
    }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <AdminPageHeader eyebrow="System" title="Platform settings" />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          Sign in with a real Super Admin account.
        </CardContent></Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        eyebrow="System"
        title="Platform settings"
        description="All mutations require reauthentication (current password). High-impact categories (commission, payments, security, requires_reauth=true) require dual approval — a different super_admin must approve each change before it's applied."
        breadcrumbs={[{ label: "Super Admin", href: "/admin" }, { label: "Settings" }]}
      />

      {/* Language preference */}
      <Card>
        <CardHeader><CardTitle className="text-base">Language preference</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-3">Choose your preferred language for the NetLodge admin interface.</p>
          <LanguageSwitcher />
        </CardContent>
      </Card>

      {/* Pending changes (awaiting approval) */}
      {changes.length > 0 && (
        <Card className="border-warning/40 bg-warning/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-warning-foreground">
              <Clock className="h-4 w-4" />
              Pending changes awaiting approval ({changes.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {changes.map((c) => (
                <li key={c.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-medium">{c.setting_key}</p>
                    <Badge variant="outline" className="text-xs">{c.status}</Badge>
                    {c.requires_dual_approval && (
                      <Badge variant="outline" className="text-xs text-warning-foreground">
                        <AlertTriangle className="mr-1 h-3 w-3" /> high-impact
                      </Badge>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      Submitted {formatRelativeTime(c.submitted_at)}
                    </span>
                  </div>
                  <p className="text-sm">
                    <span className="font-mono text-muted-foreground">{c.old_value || "(empty)"}</span>
                    {" → "}
                    <span className="font-mono font-medium">{c.new_value}</span>
                  </p>
                  <p className="text-xs italic text-muted-foreground">Reason: {c.reason}</p>
                  {c.requires_dual_approval && (
                    <p className="text-xs text-warning-foreground">
                      ⚠ This is a high-impact change — a DIFFERENT super_admin must approve it.
                    </p>
                  )}
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" variant="default" onClick={() => handleApprove(c.id)} disabled={submitting}>
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Approve & Apply
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleReject(c.id)} disabled={submitting}>
                      <XCircle className="mr-1 h-3.5 w-3.5" /> Reject
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Search + refresh */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <Input placeholder="Search key, label, or category…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-64" />
          <Button variant="ghost" size="sm" className="h-9 ml-auto" onClick={() => { fetchSettings(); fetchChanges(); }} disabled={loading || changesLoading}>
            {(loading || changesLoading) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Refresh"}
          </Button>
        </CardContent>
      </Card>

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span><Button variant="outline" size="sm" onClick={fetchSettings}>Retry</Button>
          </CardContent>
        </Card>
      )}

      {!error && loading && (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      )}

      {!error && !loading && grouped.length === 0 && (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No settings match your filters.</CardContent></Card>
      )}

      {!error && !loading && grouped.map(([category, items]) => (
        <Card key={category}>
          <CardContent className="p-0">
            <div className="flex items-center justify-between border-b border-border p-4">
              <p className="text-sm font-medium capitalize">{category.replace(/_/g, " ")} settings</p>
              <Badge variant="outline" className="text-xs">{items.length}</Badge>
            </div>
            <ul className="divide-y divide-border">
              {items.map((s) => (
                <li key={s.id} className="space-y-1 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-medium">{s.key}</p>
                    {s.is_sensitive && (
                      <Badge variant="outline" className="text-xs text-warning-foreground">
                        <Lock className="mr-1 h-3 w-3" /> sensitive
                      </Badge>
                    )}
                    {s.requires_reauth && (
                      <Badge variant="outline" className="text-xs text-info">requires reauth</Badge>
                    )}
                    <Badge variant="outline" className="text-xs">{s.type}</Badge>
                    {s.unit && <Badge variant="outline" className="text-xs">{s.unit}</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground" title={formatDateTime(s.updated_at)}>
                      Updated {formatRelativeTime(s.updated_at)}
                    </span>
                  </div>
                  <p className="text-sm">{s.label}</p>
                  {s.description && <p className="text-xs text-muted-foreground">{s.description}</p>}
                  <div className="flex items-center gap-3">
                    <p className="text-xs flex-1">
                      <span className="text-muted-foreground">Value:</span>{" "}
                      <span className={`font-mono ${s.is_sensitive ? "text-muted-foreground" : "text-foreground"}`}>
                        {s.value}
                      </span>
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(s)}
                      disabled={s.is_sensitive}
                      title={s.is_sensitive ? "Sensitive values cannot be edited via this UI" : "Propose a change"}
                    >
                      <Pencil className="mr-1 h-3 w-3" /> Propose change
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}

      {/* Edit dialog — propose a setting change */}
      <Dialog open={editTarget !== null} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Propose setting change</DialogTitle>
            <DialogDescription>
              {editTarget && (
                <>
                  Change <span className="font-mono">{editTarget.key}</span> ({editTarget.label}).
                  {editTarget.requires_reauth && (
                    <span className="block mt-2 text-warning-foreground">
                      ⚠ High-impact change — a DIFFERENT super_admin must approve this before it's applied.
                    </span>
                  )}
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="newValue">
                New value {editTarget?.unit && <span className="text-muted-foreground">({editTarget.unit})</span>}
              </Label>
              <Input
                id="newValue"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Enter the new value…"
              />
              {editTarget && (
                <p className="text-xs text-muted-foreground">
                  Current value: <span className="font-mono">{editTarget.value}</span>
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="reason">
                Reason <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this change is needed (min 10 characters)…"
                rows={3}
                maxLength={1000}
              />
              <p className="text-xs text-muted-foreground">{reason.length}/1000</p>
            </div>

            <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
              <Label htmlFor="currentPassword" className="flex items-center gap-1">
                <Lock className="h-3 w-3" /> Current password (reauthentication)
              </Label>
              <Input
                id="currentPassword"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter your password to confirm…"
                autoComplete="current-password"
              />
              <p className="text-xs text-muted-foreground">
                We verify your password via Supabase Auth before recording the change. This is a defense against session hijacking.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={handleSubmitChange} disabled={submitting || !newValue.trim() || reason.trim().length < 10 || !currentPassword}>
              {submitting ? (
                <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Submitting…</>
              ) : (
                "Submit for approval"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
