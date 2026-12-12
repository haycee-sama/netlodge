"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, Bell, Shield, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/page-components";
import { toast } from "sonner";

export default function AgentSettingsPage() {
  const [prefs, setPrefs] = React.useState({ email_enabled: true, sms_enabled: false, push_enabled: true });
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/v1/landlord/notification-preferences", { credentials: "include", headers: { Accept: "application/json" } });
        const json = (await res.json().catch(() => null)) as { data?: { email_enabled: boolean; sms_enabled: boolean; push_enabled: boolean } } | null;
        if (res.ok && json?.data) setPrefs(json.data);
      } catch { /* ignore */ }
      setLoading(false);
    })();
  }, []);

  async function updatePref(key: keyof typeof prefs, value: boolean) {
    setPrefs({ ...prefs, [key]: value });
    setSaving(true);
    try {
      const res = await fetch("/api/v1/landlord/notification-preferences", {
        method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      if (res.ok) toast.success("Preference saved");
      else { setPrefs(prev => ({ ...prev, [key]: !value })); toast.error("Save failed"); }
    } catch { setPrefs(prev => ({ ...prev, [key]: !value })); toast.error("Network error"); }
    setSaving(false);
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader eyebrow="Settings" title="Account settings" description="Manage your notification preferences and account." />
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Bell className="h-4 w-4" aria-hidden /> Notification channels</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Choose how you want to receive notifications about assignments, bookings, and messages.</p>
          <div className="space-y-3">
            <PrefRow label="Email notifications" description="Assignment updates, booking alerts, messages" checked={prefs.email_enabled} onChange={v => updatePref("email_enabled", v)} disabled={saving} />
            <PrefRow label="SMS notifications" description="Critical alerts only. Requires explicit opt-in and a verified Nigerian phone number." checked={prefs.sms_enabled} onChange={v => updatePref("sms_enabled", v)} disabled={saving} />
            <PrefRow label="Browser push notifications" description="Device/browser alerts when supported. Your in-app inbox remains available." checked={prefs.push_enabled} onChange={v => updatePref("push_enabled", v)} disabled={saving} />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Shield className="h-4 w-4" aria-hidden /> Security</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div><p className="text-sm font-medium">Change password</p><p className="text-xs text-muted-foreground">Update your account password</p></div>
            <Button asChild size="sm" variant="ghost"><Link href="/reset-password">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div><p className="text-sm font-medium">Two-factor authentication</p><p className="text-xs text-muted-foreground">Add an extra layer of security</p></div>
            <Badge variant="outline">Not enabled</Badge>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-lg">Account</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div><p className="text-sm font-medium">Profile</p><p className="text-xs text-muted-foreground">Update your name, phone, professional info</p></div>
            <Button asChild size="sm" variant="ghost"><Link href="/agent/profile">Go <ArrowRight className="ml-1 h-3 w-3" aria-hidden /></Link></Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PrefRow({ label, description, checked, onChange, disabled }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <div className="space-y-0.5"><Label className="text-sm font-normal cursor-pointer">{label}</Label><p className="text-xs text-muted-foreground">{description}</p></div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}
