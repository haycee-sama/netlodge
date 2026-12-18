"use client";

import * as React from "react";
import { Globe, Palette, ShieldCheck, SlidersHorizontal, Bell, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-components";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { useI18n } from "@/lib/i18n/context";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { toast } from "sonner";

const LOCALES = [
  { code: "en", label: "English" },
  { code: "ig", label: "Igbo" },
  { code: "yo", label: "Yorùbá" },
  { code: "ha", label: "Hausa" },
] as const;

export default function AdminSettingsPage() {
  const { locale, setLocale } = useI18n();
  const { session } = useAuth();
  const [notificationPrefs, setNotificationPrefs] = React.useState({ email_enabled: true, sms_enabled: false });
  const [prefsLoading, setPrefsLoading] = React.useState(true);
  const [prefsSaving, setPrefsSaving] = React.useState(false);
  const [prefsError, setPrefsError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    fetch("/api/v1/notification-preferences", { credentials: "include", cache: "no-store" })
      .then(async (response) => {
        const json = await response.json().catch(() => null);
        if (!response.ok || !json?.data) throw new Error(json?.error?.message ?? "Could not load preferences");
        if (active) setNotificationPrefs({
          email_enabled: Boolean(json.data.email_enabled),
          sms_enabled: Boolean(json.data.sms_enabled),
        });
      })
      .catch(() => { if (active) setPrefsError("Could not load notification preferences."); })
      .finally(() => { if (active) setPrefsLoading(false); });
    return () => { active = false; };
  }, []);

  async function updateNotificationPref(key: "email_enabled" | "sms_enabled", value: boolean) {
    const previous = notificationPrefs;
    setNotificationPrefs({ ...previous, [key]: value });
    setPrefsSaving(true);
    setPrefsError(null);
    try {
      const response = await fetch("/api/v1/notification-preferences", {
        method: "PATCH", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not save preference");
      toast.success("Notification preference saved");
    } catch (error) {
      setNotificationPrefs(previous);
      toast.error(error instanceof Error ? error.message : "Could not save preference");
    } finally {
      setPrefsSaving(false);
    }
  }

  function changeLocale(code: string) {
    if (code === locale) return;
    setLocale(code as typeof locale);
    toast.success("Language preference updated");
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Preferences" title="Account settings" description="Personal display preferences for your NetLodge workspace." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-border/70 shadow-sm">
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Palette className="h-4 w-4 text-primary" /> Appearance</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-between gap-4">
            <div><p className="text-sm font-medium">Workspace theme</p><p className="mt-1 text-xs text-muted-foreground">Choose a comfortable light or dark appearance.</p></div>
            <ThemeToggle />
          </CardContent>
        </Card>
        <Card className="border-border/70 shadow-sm">
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Globe className="h-4 w-4 text-primary" /> Language</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            {LOCALES.map((item) => <Button key={item.code} type="button" size="sm" variant={locale === item.code ? "default" : "outline"} onClick={() => changeLocale(item.code)}>{item.label}</Button>)}
          </CardContent>
        </Card>
      </div>
      <Card className="border-border/70 shadow-sm">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Bell className="h-4 w-4 text-primary" /> Notification delivery</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">In-app notifications remain available. Manage optional email and critical SMS delivery for this staff account.</p>
          {prefsLoading ? <p className="text-sm text-muted-foreground">Loading preferences…</p> : prefsError ? (
            <div className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" aria-hidden />{prefsError}</div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <div><Label className="text-sm font-medium">Email notifications</Label><p className="text-xs text-muted-foreground">Booking, payment and administrative updates.</p></div>
                <Switch checked={notificationPrefs.email_enabled} onCheckedChange={value => updateNotificationPref("email_enabled", value)} disabled={prefsSaving} />
              </div>
              <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <div><Label className="text-sm font-medium">Critical SMS alerts</Label><p className="text-xs text-muted-foreground">Requires explicit opt-in and a verified Nigerian phone number.</p></div>
                <Switch checked={notificationPrefs.sms_enabled} onCheckedChange={value => updateNotificationPref("sms_enabled", value)} disabled={prefsSaving} />
              </div>
              {prefsSaving ? <p className="text-xs text-muted-foreground">Saving…</p> : null}
            </>
          )}
        </CardContent>
      </Card>
      <Card className="border-border/70 shadow-sm">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4 text-primary" /> Administrative controls</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm leading-6 text-muted-foreground">Staff permissions, platform settings and integration configuration are controlled separately from personal preferences. This page does not grant or change permissions.</p>
          {session && (session.role === "root_admin" || session.role === "super_admin") ? <Link href="/admin/config" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"><SlidersHorizontal className="h-4 w-4" /> Open platform configuration</Link> : <p className="text-xs text-muted-foreground">Platform configuration is not available to this staff role.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
