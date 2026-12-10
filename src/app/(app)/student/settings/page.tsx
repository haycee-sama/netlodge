"use client";
import * as React from "react";
import Link from "next/link";
import { Loader2, Globe, Moon, Sun, ShieldCheck, User, Bell, CreditCard, Heart, Wrench, Wallet, MessageSquare, LifeBuoy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-components";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { useI18n } from "@/lib/i18n/context";
import { toast } from "sonner";

/**
 * /student/settings — preferences hub for students.
 *
 * Previously the role-shell dropdown linked to /student/settings, but no
 * such page existed → 404. This page consolidates the user-facing settings
 * the role-shell dropdown promises: language/locale, theme, plus quick
 * links to profile, security, notifications, and the other student
 * account pages.
 */

const LOCALES: Array<{ code: string; label: string }> = [
  { code: "en", label: "English" },
  { code: "ig", label: "Igbo" },
  { code: "yo", label: "Yorùbá" },
  { code: "ha", label: "Hausa" },
];

interface QuickLink { href: string; icon: React.ReactNode; label: string; description: string; }

export default function StudentSettingsPage() {
  const { locale, setLocale } = useI18n();
  const [savingLocale, setSavingLocale] = React.useState(false);
  const [notificationPrefs, setNotificationPrefs] = React.useState({ email_enabled: true, sms_enabled: false, push_enabled: true });
  const [prefsLoading, setPrefsLoading] = React.useState(true);
  const [prefsSaving, setPrefsSaving] = React.useState(false);


  React.useEffect(() => {
    let active = true;
    fetch("/api/v1/student/notification-preferences", { credentials: "include", cache: "no-store" })
      .then(async response => {
        const json = await response.json().catch(() => null);
        if (!response.ok || !json?.data) throw new Error(json?.error?.message ?? "Could not load preferences");
        if (active) setNotificationPrefs({ email_enabled: Boolean(json.data.email_enabled), sms_enabled: Boolean(json.data.sms_enabled), push_enabled: Boolean(json.data.push_enabled) });
      })
      .catch(error => { if (active) toast.error(error instanceof Error ? error.message : "Could not load preferences"); })
      .finally(() => { if (active) setPrefsLoading(false); });
    return () => { active = false; };
  }, []);

  async function updateNotificationPref(key: "email_enabled" | "sms_enabled" | "push_enabled", value: boolean) {
    const previous = notificationPrefs;
    setNotificationPrefs({ ...previous, [key]: value });
    setPrefsSaving(true);
    try {
      const response = await fetch("/api/v1/student/notification-preferences", { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error?.message ?? "Could not save preference");
      toast.success("Notification preference saved");
    } catch (error) {
      setNotificationPrefs(previous);
      toast.error(error instanceof Error ? error.message : "Could not save preference");
    } finally { setPrefsSaving(false); }
  }

  async function handleLocaleChange(code: string) {
    if (code === locale) return;
    setSavingLocale(true);
    try {
      // Locale is persisted client-side by the i18n context (localStorage).
      // The profiles table does not yet carry a preferred_locale column, so
      // we apply the change locally only — it still survives across
      // sessions on the same device.
      setLocale(code as typeof locale);
      toast.success("Language preference updated");
    } catch {
      toast.error("Could not update language preference");
    }
    setSavingLocale(false);
  }

  const quickLinks: QuickLink[] = [
    { href: "/student/profile", icon: <User className="h-4 w-4" aria-hidden />, label: "Profile", description: "Personal & academic information" },
    { href: "/student/security", icon: <ShieldCheck className="h-4 w-4" aria-hidden />, label: "Security", description: "Password, 2FA, sessions" },
    { href: "/student/notifications", icon: <Bell className="h-4 w-4" aria-hidden />, label: "Notifications", description: "Inbox and delivery preferences" },
    { href: "/student/payments", icon: <CreditCard className="h-4 w-4" aria-hidden />, label: "Payment history", description: "Receipts and payment records" },
    { href: "/student/bank-details", icon: <Wallet className="h-4 w-4" aria-hidden />, label: "Bank details", description: "Refund destination account" },
    { href: "/student/maintenance", icon: <Wrench className="h-4 w-4" aria-hidden />, label: "Maintenance", description: "Report maintenance issues" },
    { href: "/student/favourites", icon: <Heart className="h-4 w-4" aria-hidden />, label: "Saved properties", description: "Properties you've shortlisted" },
    { href: "/student/messages", icon: <MessageSquare className="h-4 w-4" aria-hidden />, label: "Messages", description: "Conversations with landlords" },
    { href: "/student/support", icon: <LifeBuoy className="h-4 w-4" aria-hidden />, label: "Support", description: "Help centre & support tickets" },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Settings" title="Account settings" description="Manage your preferences and account configuration." />

      {/* Language / locale */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><Globe className="h-4 w-4" aria-hidden /> Language preference</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Choose the language NetLodge displays to you. This preference is saved on this device.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOCALES.map((l) => (
              <button
                key={l.code}
                onClick={() => handleLocaleChange(l.code)}
                disabled={savingLocale}
                className={`flex items-center justify-between rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/40 disabled:opacity-50 ${
                  locale === l.code ? "border-primary bg-primary/5" : "border-border"
                }`}
              >
                <span className="font-medium">{l.label}</span>
                {locale === l.code && (savingLocale
                  ? <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
                  : <span className="text-xs text-primary">Active</span>)}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>


      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Bell className="h-4 w-4" aria-hidden /> Notification delivery</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Choose which channels may send account and booking updates. Your in-app inbox remains available.</p>
          {prefsLoading ? <p className="text-sm text-muted-foreground">Loading preferences…</p> : (
            <div className="space-y-3">
              {([["email_enabled", "Email updates"], ["sms_enabled", "SMS updates"], ["push_enabled", "Push updates"]] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border p-3">
                  <span className="text-sm font-medium">{label}</span>
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={notificationPrefs[key]} disabled={prefsSaving} onChange={event => updateNotificationPref(key, event.target.checked)} aria-label={label} />
                </label>
              ))}
              {prefsSaving && <p className="text-xs text-muted-foreground">Saving…</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Theme */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><Sun className="h-4 w-4" aria-hidden /> Appearance</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <div>
            <Label className="text-sm font-medium">Theme</Label>
            <p className="text-xs text-muted-foreground">Switch between light and dark mode.</p>
          </div>
          <ThemeToggle />
        </CardContent>
      </Card>

      {/* Quick links */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Account</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2">
          {quickLinks.map((q) => (
            <Link
              key={q.href}
              href={q.href}
              className="flex items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/40"
            >
              <span className="mt-0.5 text-primary">{q.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{q.label}</span>
                <span className="block text-xs text-muted-foreground">{q.description}</span>
              </span>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
