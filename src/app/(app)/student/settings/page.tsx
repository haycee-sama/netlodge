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
    { href: "/student/notifications", icon: <Bell className="h-4 w-4" aria-hidden />, label: "Notifications", description: "Manage notification preferences" },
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
          <p className="text-sm text-muted-foreground">Choose the language NetLodge displays to you. Changes apply immediately and persist across sessions.</p>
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
