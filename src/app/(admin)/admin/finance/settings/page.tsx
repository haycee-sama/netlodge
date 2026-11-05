"use client";

import * as React from "react";
import { Settings, Loader2, Banknote, Percent, ShieldCheck, Pencil, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { sanitizeError } from "@/lib/utils/error-sanitize";
import { toast } from "sonner";

interface SettingRow {
  key: string;
  label: string;
  description: string;
  value: string;
  unit: string;
  category: string;
}

export default function FinanceSettingsPage() {
  const { session } = useAuth();
  const [settings, setSettings] = React.useState<SettingRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [editTarget, setEditTarget] = React.useState<SettingRow | null>(null);
  const [editValue, setEditValue] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const isSupabaseAuth = session?.authenticated === true;
  const isSuperAdmin = session?.role === "super_admin";

  const fetchSettings = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    try {
      const res = await fetch("/api/admin/finance/settings", { credentials: "include" });
      if (!res.ok) {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const { data, error: dbError } = await supabase
          .from("platform_settings")
          .select("key, label, description, value, unit, category")
          .order("category, key");
        if (dbError) throw new Error(sanitizeError(dbError));
        setSettings(data ?? []);
      } else {
        const data = await res.json();
        setSettings(data.items ?? data.settings ?? []);
      }
    } catch (e) {
      setError(sanitizeError(e));
    } finally { setLoading(false); }
  }, [isSupabaseAuth]);

  React.useEffect(() => { fetchSettings(); }, [fetchSettings]);

  const grouped = React.useMemo(() => {
    const groups: Record<string, SettingRow[]> = {};
    for (const s of settings) {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    }
    return groups;
  }, [settings]);

  function openEdit(s: SettingRow) {
    setEditTarget(s);
    setEditValue(s.value);
  }

  async function saveEdit() {
    if (!editTarget) return;
    if (!editValue.trim()) { toast.error("Value is required"); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/finance/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ key: editTarget.key, value: editValue.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      toast.success("Setting updated", {
        description: `${editTarget.label}: ${data.oldValue} → ${data.newValue}`,
      });
      setEditTarget(null);
      await fetchSettings();
    } catch (e) {
      toast.error("Could not update setting", { description: sanitizeError(e) });
    } finally { setSaving(false); }
  }

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Fee configuration" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Finance operations"
        title="Fee configuration"
        description={isSuperAdmin
          ? "View and modify platform fee settings. Changes are audit-logged."
          : "Read-only view of platform fee settings. Only super admins can modify these values."}
        breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Fee configuration" }]}
      />

      {error ? (
        <Card className="border-destructive/40 bg-destructive/5"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>
      ) : Object.keys(grouped).length === 0 ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No fee settings found.</CardContent></Card>
      ) : (
        Object.entries(grouped).map(([category, items]) => (
          <Card key={category}>
            <CardHeader>
              <CardTitle className="text-base capitalize flex items-center gap-2">
                {category === "commission" && <Percent className="h-4 w-4" />}
                {category === "booking" && <Banknote className="h-4 w-4" />}
                {category === "payments" && <Banknote className="h-4 w-4" />}
                {category === "security" && <ShieldCheck className="h-4 w-4" />}
                {category}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.map((s) => (
                <div key={s.key} className="flex items-start justify-between gap-4 border-b pb-3 last:border-0 last:pb-0">
                  <div className="min-w-0 space-y-0.5 flex-1">
                    <p className="text-sm font-medium">{s.label}</p>
                    <p className="text-xs text-muted-foreground">{s.description}</p>
                    <p className="font-mono text-[10px] text-muted-foreground/60">{s.key}</p>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    <Badge variant="outline" className="text-sm font-semibold">
                      {s.value}{s.unit && ` ${s.unit}`}
                    </Badge>
                    {isSuperAdmin && (
                      <Button variant="ghost" size="sm" onClick={() => openEdit(s)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}

      <Card className="border-muted/40 bg-muted/10">
        <CardContent className="p-4 text-xs text-muted-foreground">
          <ShieldCheck className="mr-2 inline h-3.5 w-3.5" />
          {isSuperAdmin
            ? "Changes to these settings are audit-logged and take effect immediately. Exercise caution — incorrect values can break payment calculations."
            : "These settings control how fees are calculated across the platform. Only super admins can modify these values."}
        </CardContent>
      </Card>

      {/* Edit dialog */}
      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit: {editTarget?.label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">{editTarget?.description}</p>
            <div className="space-y-1.5">
              <Label htmlFor="settingValue">New value {editTarget?.unit && `(${editTarget.unit})`}</Label>
              <Input
                id="settingValue"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                placeholder={editTarget?.value}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Current value: <span className="font-mono font-medium">{editTarget?.value}{editTarget?.unit && ` ${editTarget.unit}`}</span>
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={saving || !editValue.trim()}>
              {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : <><Save className="mr-2 h-4 w-4" /> Save</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
