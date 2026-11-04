"use client";

import * as React from "react";
import { Settings, Loader2, Banknote, Percent, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader } from "@/components/admin/admin-page-components";
import { useAuth } from "@/lib/auth/auth-context";
import { sanitizeError } from "@/lib/utils/error-sanitize";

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
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    // Fetch platform settings (finance-scoped — RLS allows finance_admin SELECT)
    fetch("/api/admin/finance/settings", { credentials: "include" })
      .then(async (r) => {
        if (!r.ok) {
          // Fall back to direct query via Supabase client
          const { createClient } = await import("@/lib/supabase/client");
          const supabase = createClient();
          const { data, error: dbError } = await supabase
            .from("platform_settings")
            .select("key, label, description, value, unit, category")
            .order("category, key");
          if (dbError) throw new Error(sanitizeError(dbError));
          setSettings(data ?? []);
        } else {
          const data = await r.json();
          setSettings(data.items ?? data.settings ?? []);
        }
        setLoading(false);
      })
      .catch((e) => { setError(sanitizeError(e)); setLoading(false); });
  }, [isSupabaseAuth]);

  // Group settings by category
  const grouped = React.useMemo(() => {
    const groups: Record<string, SettingRow[]> = {};
    for (const s of settings) {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    }
    return groups;
  }, [settings]);

  if (!isSupabaseAuth) return <div className="mx-auto max-w-5xl"><AdminPageHeader title="Finance settings" /><Card><CardContent className="p-6 text-center text-sm text-muted-foreground">Sign in.</CardContent></Card></div>;
  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <AdminPageHeader
        eyebrow="Finance operations"
        title="Fee configuration"
        description="Read-only view of platform fee settings. Only super admins can modify these values."
        breadcrumbs={[{ label: "Finance Admin", href: "/admin/finance" }, { label: "Settings" }]}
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
                {category === "payout" && <ShieldCheck className="h-4 w-4" />}
                {category}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.map((s) => (
                <div key={s.key} className="flex items-start justify-between gap-4 border-b pb-3 last:border-0 last:pb-0">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium">{s.label}</p>
                    <p className="text-xs text-muted-foreground">{s.description}</p>
                    <p className="font-mono text-[10px] text-muted-foreground/60">{s.key}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge variant="outline" className="text-sm font-semibold">
                      {s.value}{s.unit && ` ${s.unit}`}
                    </Badge>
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
          These settings control how fees are calculated across the platform. Changes require super admin approval and are logged in the audit trail.
        </CardContent>
      </Card>
    </div>
  );
}
