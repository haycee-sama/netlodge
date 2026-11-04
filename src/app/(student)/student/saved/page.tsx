"use client";

import * as React from "react";
import Link from "next/link";
import { Heart, Search, Trash2, Loader2, ChevronRight } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { VerificationBadge } from "@/components/shared/status-badges";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";
import { formatNgn, formatRelativeTime } from "@/lib/utils/format";
import { toast } from "sonner";
import { sanitizeError } from "@/lib/utils/error-sanitize";

interface SavedPropertyRow {
  id: string;
  property_id: string;
  notes: string | null;
  created_at: string;
  properties: {
    id: string;
    name: string;
    slug: string;
    city: string;
    state: string;
    status: string;
    verification_status: string;
    price_from_kobo: number;
    price_to_kobo: number;
  } | null;
}

export default function StudentSavedPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [saved, setSaved] = React.useState<SavedPropertyRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState("date_desc");
  const isSupabaseAuth = session?.authenticated === true;

  const fetchSaved = React.useCallback(async () => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("saved_properties")
        .select(`
          id, property_id, notes, created_at,
          properties ( id, name, slug, city, state, status, verification_status, price_from_kobo, price_to_kobo )
        `)
        .eq("user_id", session!.userId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(sanitizeError(error));
      setSaved((data ?? []) as unknown as SavedPropertyRow[]);
    } catch (e) {
      setError(sanitizeError(e));
    } finally {
      setLoading(false);
    }
  }, [isSupabaseAuth, session]);

  React.useEffect(() => { fetchSaved(); }, [fetchSaved]);

  async function removeItem(id: string) {
    if (!isSupabaseAuth) return;
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("saved_properties")
        .delete()
        .eq("id", id)
        .eq("user_id", session!.userId);
      if (error) throw new Error(sanitizeError(error));
      setSaved((s) => s.filter((x) => x.id !== id));
      toast.success(t("student.saved.removedToast"));
    } catch (e) {
      toast.error(t("student.saved.couldNotRemove"), { description: sanitizeError(e) });
    }
  }

  if (!isSupabaseAuth) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader eyebrow={t("student.saved.eyebrow")} title={t("student.saved.title")} />
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">
          {t("student.saved.signInPrompt")}
        </CardContent></Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow={t("student.saved.eyebrow")}
        title={t("student.saved.title")}
        description={t("student.saved.description")}
      />

      {error && (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="flex items-center justify-between p-4 text-sm text-destructive">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={fetchSaved}>{t("common.retry")}</Button>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : saved.length === 0 ? (
        <EmptyState
          className="mt-4"
          icon={<Heart className="h-5 w-5" aria-hidden />}
          title="No saved properties"
          description="Tap the heart icon on any property to save it here."
          action={<Button asChild size="sm"><Link href="/student/search">Browse properties</Link></Button>}
        />
      ) : (
        <>
          {/* Filter bar */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search by name or city…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="date_desc">Newest first</SelectItem>
                <SelectItem value="date_asc">Oldest first</SelectItem>
                <SelectItem value="price_asc">Lowest price</SelectItem>
                <SelectItem value="price_desc">Highest price</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {(() => {
            const filtered = saved.filter(s => {
              if (q) { const ql = q.toLowerCase(); return `${s.properties?.name ?? ""} ${s.properties?.city ?? ""}`.toLowerCase().includes(ql); }
              return true;
            }).sort((a, b) => {
              if (sort === "price_asc") return (a.properties?.price_from_kobo ?? 0) - (b.properties?.price_from_kobo ?? 0);
              if (sort === "price_desc") return (b.properties?.price_from_kobo ?? 0) - (a.properties?.price_from_kobo ?? 0);
              if (sort === "date_asc") return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
              return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
            });
            if (filtered.length === 0) return <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No saved properties match your search.</CardContent></Card>;
            return (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((s) => {
            const p = s.properties;
            if (!p) return null;
            return (
              <Card key={s.id} className="overflow-hidden">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/properties/${p.slug}`} className="font-medium hover:underline">
                      {p.name}
                    </Link>
                  </div>
                  <p className="text-xs text-muted-foreground">{p.city}, {p.state}</p>
                  {p.price_from_kobo > 0 && <Price minKobo={p.price_from_kobo} maxKobo={p.price_to_kobo || p.price_from_kobo} fromLabel suppressFromOnRange period="/yr" />}
                  <Button variant="ghost" size="sm" onClick={() => removeItem(s.id)} className="text-destructive">
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Remove
                  </Button>
                </CardContent>
              </Card>
            );
          })}
              </div>
            );
          })()}
        </>
      )}

      {/* Saved Searches section */}
      <SavedSearchesList />
    </div>
  );
}

// Saved Searches component — fetches from /api/saved-searches
function SavedSearchesList() {
  const [searches, setSearches] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    fetch("/api/saved-searches", { credentials: "include" })
      .then(r => r.json())
      .then(data => { setSearches(data.items ?? []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  if (loading) return null;
  if (searches.length === 0) return null;

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Saved Searches</h2>
      <ul className="space-y-2">
        {searches.map(s => (
          <li key={s.id}>
            <Link
              href={`/search?${new URLSearchParams(s.filters || {}).toString()}`}
              className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted/40"
            >
              <div>
                <p className="text-sm font-medium">{s.name}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(s.created_at).toLocaleDateString()}
                </p>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
