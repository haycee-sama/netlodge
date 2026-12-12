"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, AlertCircle, Bell, Shield, ArrowRight, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

interface Prefs {
  email_enabled: boolean;
  sms_enabled: boolean;
  push_enabled: boolean;
}

export default function LandlordSettingsPage() {
  const [prefs, setPrefs] = React.useState<Prefs | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function loadPrefs() {
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/v1/landlord/notification-preferences", { credentials: "include", headers: { Accept: "application/json" } });
      const json = (await res.json().catch(() => null)) as { data?: Prefs; error?: { message?: string } } | null;
      if (!res.ok) setError(json?.error?.message ?? `HTTP ${res.status}`);
      else setPrefs(json?.data ?? { email_enabled: true, sms_enabled: false, push_enabled: true });
    } catch { setError("Network error"); }
    setLoading(false);
  }

  React.useEffect(() => { loadPrefs(); }, []);

  async function updatePref(key: keyof Prefs, value: boolean) {
    if (!prefs) return;
    setPrefs({ ...prefs, [key]: value }); // optimistic update
    setSaving(true);
    try {
      const res = await fetch("/api/v1/landlord/notification-preferences", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      if (res.ok) toast.success("Preference saved");
      else {
        // Revert on failure
        setPrefs(prev => prev ? { ...prev, [key]: !value } : prev);
        toast.error("Save failed");
      }
    } catch {
      setPrefs(prev => prev ? { ...prev, [key]: !value } : prev);
      toast.error("Network error");
    }
    setSaving(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Settings" title="Account settings" description="Manage your notification preferences and account." />

      {error && (
        <Card><CardContent className="p-6 text-sm text-destructive flex items-center gap-2"><AlertCircle className="h-4 w-4" aria-hidden /> {error}</CardContent></Card>
      )}

      {/* Notification preferences */}
      {prefs && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg"><Bell className="h-4 w-4" aria-hidden /> Notification channels</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">Choose how you want to receive notifications about bookings, payouts, reviews, and more.</p>
            <div className="space-y-3">
              <PrefRow
                label="Email notifications"
                description="Booking alerts, payout updates, review notifications"
                checked={prefs.email_enabled}
                onChange={v => updatePref("email_enabled", v)}
                disabled={saving}
              />
              <PrefRow
                label="SMS notifications"
                description="Critical alerts only. Requires explicit opt-in and a verified Nigerian phone number."
                checked={prefs.sms_enabled}
                onChange={v => updatePref("sms_enabled", v)}
                disabled={saving}
              />
              <PrefRow
                label="Browser push notifications"
                description="Device/browser alerts when supported. Your in-app inbox remains available."
                checked={prefs.push_enabled}
                onChange={v => updatePref("push_enabled", v)}
                disabled={saving}
              />
            </div>
            {saving && <p className="text-xs text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Saving...</p>}
          </CardContent>
        </Card>
      )}

      {/* Security */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><Shield className="h-4 w-4" aria-hidden /> Security</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Change password</p>
              <p className="text-xs text-muted-foreground">Update your account password</p>
            </div>
            <Button asChild size="sm" variant="ghost"><Link href="/reset-password">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Two-factor authentication</p>
              <p className="text-xs text-muted-foreground">Add an extra layer of security to your account</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">Not enabled</Badge>
              <Button size="sm" variant="outline" disabled title="2FA setup coming soon">Enable</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Account links */}
      <Card>
        <CardHeader><CardTitle className="text-lg">Account</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Profile</p>
              <p className="text-xs text-muted-foreground">Update your name, phone, and business name</p>
            </div>
            <Button asChild size="sm" variant="ghost"><Link href="/landlord/profile">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Verification</p>
              <p className="text-xs text-muted-foreground">View and manage your verification status</p>
            </div>
            <Button asChild size="sm" variant="ghost"><Link href="/landlord/verification">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <p className="text-sm font-medium">Payout references</p>
              <p className="text-xs text-muted-foreground">Review references used in past payout requests</p>
            </div>
            <Button asChild size="sm" variant="ghost"><Link href="/landlord/bank-details">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PrefRow({ label, description, checked, onChange, disabled }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <div className="space-y-0.5">
        <Label className="text-sm font-normal cursor-pointer">{label}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}
