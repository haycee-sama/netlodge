"use client";

import * as React from "react";
import { Globe, Palette, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-components";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { useI18n } from "@/lib/i18n/context";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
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
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4 text-primary" /> Administrative controls</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm leading-6 text-muted-foreground">Staff permissions, platform settings and integration configuration are controlled separately from personal preferences. This page does not grant or change permissions.</p>
          {session && (session.role === "root_admin" || session.role === "super_admin") ? <Link href="/admin/config" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"><SlidersHorizontal className="h-4 w-4" /> Open platform configuration</Link> : <p className="text-xs text-muted-foreground">Platform configuration is not available to this staff role.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
