"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, Search as SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { LoadingIndicator } from "@/components/shared/loading-indicator";
import { fetchProperties, fetchUniversities, type PropertyWithRelations } from "@/lib/supabase/property-service";
import { PropertyCardAdapter } from "@/components/public/property-card-adapter";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/context";

export function PropertiesPage() {
  const { t } = useI18n();
  const [properties, setProperties] = React.useState<PropertyWithRelations[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [universityId, setUniversityId] = React.useState<string>("");
  const [universities, setUniversities] = React.useState<{ id: string; name: string; short_name: string }[]>([]);
  const [page, setPage] = React.useState(1);
  const [reloadKey, setReloadKey] = React.useState(0);
  const pageSize = 12;

  React.useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [q]);

  React.useEffect(() => {
    fetchUniversities().then((res) => {
      if (res.data) setUniversities(res.data);
    }).catch(() => undefined);
  }, []);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await fetchProperties({ q: debouncedQ || undefined, universityId: universityId || undefined, page, pageSize });
        if (!active) return;
        if (res.error) {
          setError(res.error);
        } else if (res.data) {
          setProperties(res.data.items);
          setTotal(res.data.total);
        } else {
          setProperties([]);
          setTotal(0);
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Properties could not be loaded. Please try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [debouncedQ, universityId, page, pageSize, reloadKey]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow={t("properties.eyebrow")}
        title={t("properties.title")}
        description={t("properties.description")}
      />

      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/70 p-3 shadow-sm sm:flex-row sm:items-center sm:p-4">
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search properties"
            type="search"
            placeholder={t("properties.placeholder")}
            className="h-10 pl-9"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
          />
        </div>
        <Select value={universityId} onValueChange={(v) => { setUniversityId(v === "all" ? "" : v); setPage(1); }}>
          <SelectTrigger aria-label="Filter by university" className="h-10 w-full sm:w-52">
            <SelectValue placeholder={t("properties.allUniversities")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("properties.allUniversities")}</SelectItem>
            {universities.map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.short_name} — {u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="mt-4">
        {loading && properties.length === 0 ? (
          <div className="flex items-center justify-center py-16">
            <LoadingIndicator size="sm" label={t("properties.loading")} />
          </div>
        ) : error && properties.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5" aria-hidden />}
            title={t("properties.error.title")}
            description={error}
            action={<Button variant="outline" onClick={() => setReloadKey((key) => key + 1)}>{t("properties.retry")}</Button>}
          />
        ) : properties.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5" aria-hidden />}
            title={t("properties.empty.title")}
            description={t("properties.empty.description")}
          />
        ) : (
          <>
            {(loading || error) && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-border/70 bg-card/70 px-3 py-2 text-xs text-muted-foreground" role={error ? "alert" : "status"}>
                {loading ? <LoadingIndicator size="xs" label={t("properties.loading")} /> : null}
                <span>{error ? `Showing the last successful results. ${error}` : t("properties.loading")}</span>
                {error ? <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setReloadKey((key) => key + 1)}>{t("properties.retry")}</Button> : null}
              </div>
            )}
            <p className="mb-4 text-sm text-muted-foreground">
              {t("properties.showing", { x: properties.length, y: total })}
            </p>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {properties.map((p) => (
                <PropertyCardAdapter key={p.id} property={p} />
              ))}
            </div>
            {total > pageSize && (
              <div className="mt-6 flex items-center justify-center gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  {t("properties.previous")}
                </Button>
                <span className="text-sm text-muted-foreground">{t("properties.pageOf", { x: page, y: Math.ceil(total / pageSize) })}</span>
                <Button variant="outline" size="sm" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>
                  {t("properties.next")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-12 rounded-xl border border-dashed border-border bg-card/30 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          {t("properties.landlordCta.prefix")}{" "}
          <Button asChild variant="link" className="h-auto p-0 text-primary">
            <Link href="/register">{t("properties.landlordCta.action")}</Link>
          </Button>
        </p>
      </div>
    </div>
  );
}
