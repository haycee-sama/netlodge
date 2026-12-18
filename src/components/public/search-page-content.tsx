"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Map as MapIcon, LayoutGrid } from "lucide-react";
import {
  Search as SearchIcon,
  SlidersHorizontal,
  X,
  Building2,
  MapPin,
  Loader2,
  Heart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { PropertyCardAdapter } from "@/components/public/property-card-adapter";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { fetchUniversities, fetchNeighbourhoods, fetchProperties, type PropertyWithRelations } from "@/lib/supabase/property-service";
import type { SearchFilters, RentableUnitType, Facility } from "@/lib/types";
import { FACILITY_LABELS, UNIT_TYPE_LABELS } from "@/lib/types";
import { useI18n } from "@/lib/i18n/context";

// Dynamic import for the map — Leaflet requires `window` so it must be
// client-only and cannot be SSR'd.
const DynamicPropertyMap = React.lazy(() =>
  import("@/components/public/property-map").then((m) => ({ default: m.PropertyMap }))
);
import { ngnToKobo } from "@/lib/utils/format";
import { Skeleton } from "@/components/ui/skeleton";

const UNIT_TYPE_OPTIONS = Object.entries(UNIT_TYPE_LABELS) as [RentableUnitType, string][];
const FACILITY_OPTIONS = Object.keys(FACILITY_LABELS) as Facility[];

export function SearchPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const SORT_OPTIONS = [
    { value: "relevance", label: t("search.sortRelevance") },
    { value: "price_asc", label: t("search.sortPriceAsc") },
    { value: "price_desc", label: t("search.sortPriceDesc") },
    { value: "newest", label: t("search.sortNewest") },
  ] as const;
  const [loading, setLoading] = React.useState(true);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [refreshToken, setRefreshToken] = React.useState(0);
  const [results, setResults] = React.useState<PropertyWithRelations[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(() => {
    const initialPage = Number(searchParams.get("page"));
    return Number.isSafeInteger(initialPage) && initialPage > 0 ? initialPage : 1;
  });
  const pageSize = 24;
  // Pull initial state from URL
  const [q, setQ] = React.useState(searchParams.get("q") ?? "");
  const [universityId, setUniversityId] = React.useState(searchParams.get("universityId") ?? "");
  const [neighbourhoodId, setNeighbourhoodId] = React.useState(searchParams.get("neighbourhoodId") ?? "");
  const [minRentNgn, setMinRentNgn] = React.useState(() => {
    const k = searchParams.get("minPriceKobo");
    return k ? String(Number(k) / 100) : "";
  });
  const [maxRentNgn, setMaxRentNgn] = React.useState(() => {
    const k = searchParams.get("maxPriceKobo");
    return k ? String(Number(k) / 100) : "";
  });
  const [unitTypes, setUnitTypes] = React.useState<RentableUnitType[]>(
    (searchParams.get("unitTypes")?.split(",").filter(Boolean) as RentableUnitType[]) ?? [],
  );
  const [facilities, setFacilities] = React.useState<Facility[]>(
    (searchParams.get("facilities")?.split(",").filter(Boolean) as Facility[]) ?? [],
  );
  const [viewMode, setViewMode] = React.useState<"list" | "map">("list");
  const [sortBy, setSortBy] = React.useState<(typeof SORT_OPTIONS)[number]["value"]>(() => {
    const initialSort = searchParams.get("sortBy");
    return initialSort === "price_asc" || initialSort === "price_desc" || initialSort === "newest"
      ? initialSort
      : "relevance";
  });

  const [universities, setUniversities] = React.useState<any[]>([]);
  const [neighbourhoods, setNeighbourhoods] = React.useState<any[]>([]);

  React.useEffect(() => {
    let active = true;
    fetchUniversities()
      .then((res) => { if (active && res.data) setUniversities(res.data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const availableNeighbourhoods = React.useMemo(
    () =>
      universityId
        ? neighbourhoods.filter((n: any) => n.university_id === universityId || !n.university_id)
        : neighbourhoods,
    [universityId, neighbourhoods],
  );

  React.useEffect(() => {
    let active = true;
    setNeighbourhoods([]);
    fetchNeighbourhoods(universityId || undefined)
      .then((res) => {
        if (active && res.data) setNeighbourhoods(res.data);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [universityId]);

  // Filter changes return the result list to its first page, but the initial
  // URL-provided page must survive the first mount.
  const hasMountedSearchFilters = React.useRef(false);
  React.useEffect(() => {
    if (!hasMountedSearchFilters.current) {
      hasMountedSearchFilters.current = true;
      return;
    }
    setPage(1);
    setResults([]);
    setTotal(0);
  }, [q, universityId, neighbourhoodId, minRentNgn, maxRentNgn, unitTypes, facilities, sortBy]);

  // Re-run search when filters or page change (debounced via effect).
  React.useEffect(() => {
    const filters: SearchFilters = {
      q: q || undefined,
      universityId: universityId || undefined,
      neighbourhoodId: neighbourhoodId || undefined,
      minPriceKobo: minRentNgn ? ngnToKobo(Number(minRentNgn)) : undefined,
      maxPriceKobo: maxRentNgn ? ngnToKobo(Number(maxRentNgn)) : undefined,
      unitTypes: unitTypes.length ? unitTypes : undefined,
      facilities: facilities.length ? facilities : undefined,
      sortBy,
      page,
      pageSize,
    };
    // Sync URL (replace, not push, to keep history tidy on filter changes)
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.universityId) params.set("universityId", filters.universityId);
    if (filters.neighbourhoodId) params.set("neighbourhoodId", filters.neighbourhoodId);
    if (filters.minPriceKobo) params.set("minPriceKobo", String(filters.minPriceKobo));
    if (filters.maxPriceKobo) params.set("maxPriceKobo", String(filters.maxPriceKobo));
    if (filters.unitTypes) params.set("unitTypes", filters.unitTypes.join(","));
    if (filters.facilities) params.set("facilities", filters.facilities.join(","));
    if (filters.sortBy && filters.sortBy !== "relevance") params.set("sortBy", filters.sortBy);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    router.replace(`/search${qs ? `?${qs}` : ""}`, { scroll: false });

    let active = true;
    setLoading(true);
    setSearchError(null);
    const t = setTimeout(() => {
      void fetchProperties({
        q: q || undefined,
        universityId: universityId || undefined,
        neighbourhoodId: neighbourhoodId || undefined,
        minPriceKobo: minRentNgn ? ngnToKobo(Number(minRentNgn)) : undefined,
        maxPriceKobo: maxRentNgn ? ngnToKobo(Number(maxRentNgn)) : undefined,
        unitTypes: unitTypes.length ? unitTypes : undefined,
        facilities: facilities.length ? facilities : undefined,
        sortBy,
        page,
        pageSize,
      }).then((res) => {
        if (!active) return;
        if (res.error) throw new Error(res.error);
        setResults(res.data?.items ?? []);
        setTotal(res.data?.total ?? 0);
      }).catch((cause: unknown) => {
        if (!active) return;
        setSearchError(cause instanceof Error ? cause.message : "Search is temporarily unavailable. Please try again.");
      }).finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; clearTimeout(t); };
  }, [q, universityId, neighbourhoodId, minRentNgn, maxRentNgn, unitTypes, facilities, sortBy, page, pageSize, refreshToken]);

  function toggleArray<T>(arr: T[], v: T): T[] {
    return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];
  }

  function resetAll() {
    setQ("");
    setUniversityId("");
    setNeighbourhoodId("");
    setMinRentNgn("");
    setMaxRentNgn("");
    setUnitTypes([]);
    setFacilities([]);
    setSortBy("relevance");
  }

  const activeFilterCount =
    (q ? 1 : 0) +
    (universityId ? 1 : 0) +
    (neighbourhoodId ? 1 : 0) +
    (minRentNgn ? 1 : 0) +
    (maxRentNgn ? 1 : 0) +
    unitTypes.length +
    facilities.length;

  const FiltersPanel = (
    <div className="space-y-6">
      {/* University */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("search.university")}
        </Label>
        <Select value={universityId} onValueChange={setUniversityId}>
          <SelectTrigger aria-label={t("search.filterByUniversity")} className="w-full">
            <SelectValue placeholder={t("search.anyUniversity")} />
          </SelectTrigger>
          <SelectContent>
            {universities.map((u: any) => (
              <SelectItem key={u.id} value={u.id} className="py-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{u.short_name}</span>
                  <span className="text-xs text-muted-foreground line-clamp-1">{u.name}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Neighbourhood */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("search.neighbourhood")}
        </Label>
        <Select value={neighbourhoodId} onValueChange={setNeighbourhoodId}>
          <SelectTrigger aria-label={t("search.filterByNeighbourhood")} className="w-full">
            <SelectValue placeholder={t("search.anyNeighbourhood")} />
          </SelectTrigger>
          <SelectContent>
            {availableNeighbourhoods.map((n) => (
              <SelectItem key={n.id} value={n.id}>
                {n.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Separator />

      {/* Budget */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("search.annualRent")}
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <Input aria-label={t("search.minAnnualRent")}
            type="number"
            min={0}
            step={50000}
            placeholder={t("search.min")}
            value={minRentNgn}
            onChange={(e) => setMinRentNgn(e.target.value)}
          />
          <Input aria-label={t("search.maxAnnualRent")}
            type="number"
            min={0}
            step={50000}
            placeholder={t("search.max")}
            value={maxRentNgn}
            onChange={(e) => setMaxRentNgn(e.target.value)}
          />
        </div>
      </div>

      <Separator />

      {/* Unit type */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("search.unitType")}
        </Label>
        <div className="space-y-2">
          {UNIT_TYPE_OPTIONS.map(([value, label]) => (
            <label
              key={value}
              className="flex cursor-pointer items-center gap-2 text-sm"
              htmlFor={`ut-${value}`}
            >
              <Checkbox
                id={`ut-${value}`}
                checked={unitTypes.includes(value)}
                onCheckedChange={() => setUnitTypes((arr) => toggleArray(arr, value))}
              />
              <span className="flex-1">{label}</span>
            </label>
          ))}
        </div>
      </div>

      <Separator />

      {/* Facilities */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("search.facilities")}
        </Label>
        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {FACILITY_OPTIONS.map((value) => (
            <label
              key={value}
              className="flex cursor-pointer items-center gap-2 text-sm"
              htmlFor={`fa-${value}`}
            >
              <Checkbox
                id={`fa-${value}`}
                checked={facilities.includes(value)}
                onCheckedChange={() => setFacilities((arr) => toggleArray(arr, value))}
              />
              <span className="flex-1">{FACILITY_LABELS[value]}</span>
            </label>
          ))}
        </div>
      </div>

      {activeFilterCount > 0 && (
        <Button variant="ghost" size="sm" className="w-full" onClick={resetAll}>
          {t("search.resetAll")}
        </Button>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-[88rem] px-4 py-8 sm:px-6 lg:px-10">
      <PageHeader
        eyebrow={t("search.eyebrow")}
        title={t("search.title")}
        description={t("search.description")}
      />

      {/* Search bar */}
      <div role="search" className="mt-6 flex flex-col gap-3 rounded-[1.5rem] border border-border/80 bg-card p-3 shadow-[0_18px_55px_-38px_rgba(8,38,31,.42)] sm:flex-row sm:items-center sm:p-4">
        <div className="relative flex-1">
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input aria-label={t("search.searchProperties")}
            type="search"
            placeholder={t("search.placeholder")}
            className="h-11 pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
          <SelectTrigger aria-label={t("search.sortProperties")} className="h-11 sm:w-56">
            <SelectValue placeholder={t("search.sortBy")} />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* Mobile filter trigger */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" className="h-11 lg:hidden">
              <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden />
              {t("search.filters")}
              {activeFilterCount > 0 && (
                <Badge className="ml-2" variant="secondary">
                  {activeFilterCount}
                </Badge>
              )}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <SheetHeader>
              <SheetTitle>{t("search.filters")}</SheetTitle>
            </SheetHeader>
            <div className="mt-4">{FiltersPanel}</div>
          </SheetContent>
        </Sheet>
      </div>

      <div className="mt-7 grid gap-6 lg:grid-cols-[272px_minmax(0,1fr)] lg:gap-7">
        {/* Desktop filters sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-border/80 bg-card p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold">{t("search.filters")}</p>
              {activeFilterCount > 0 && (
                <Badge variant="secondary">{t("search.activeCount", { n: activeFilterCount })}</Badge>
              )}
            </div>
            {FiltersPanel}
          </div>
        </aside>

        {/* Results */}
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/70 px-3 py-3 text-sm text-muted-foreground sm:px-4">
            <p>
              {loading ? (
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t("search.searching")}
                </span>
              ) : (
                <span>
                  <strong className="text-foreground">{total}</strong> {total === 1 ? t("search.resultSingular", { n: total }) : t("search.resultsCount", { n: total })}
                </span>
              )}
            </p>
            <div className="flex items-center gap-2">
              {activeFilterCount > 0 && (
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={resetAll}>
                  {t("search.clearFilters")}
                </Button>
              )}
              {/* Map/list toggle */}
              <div className="flex rounded-lg border border-border p-0.5">
                <button
                  onClick={() => setViewMode("list")}
                  aria-pressed={viewMode === "list"}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden /> {t("search.listView")}
                </button>
                <button
                  onClick={() => setViewMode("map")}
                  aria-pressed={viewMode === "map"}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${viewMode === "map" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <MapIcon className="h-3.5 w-3.5" aria-hidden /> {t("search.mapView")}
                </button>
              </div>
              {/* Phase 3: removed dead "Save search" button — it called /api/saved-searches
                  which doesn't exist. Saved-searches functionality is deferred to a future phase. */}
            </div>
          </div>

          {loading && results.length === 0 ? (
            <div className="grid gap-5 sm:grid-cols-2 2xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="aspect-[4/3] w-full rounded-lg" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : searchError && results.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" aria-hidden />}
              title={t("search.unavailable.title")}
              description={t("search.unavailable.description")}
              action={<Button variant="outline" onClick={() => setRefreshToken((value) => value + 1)}>{t("search.retry")}</Button>}
            />
          ) : results.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" aria-hidden />}
              title={t("search.noMatches.title")}
              description={t("search.noMatches.description")}
              action={
                <Button variant="outline" onClick={resetAll}>
                  {t("search.resetAll")}
                </Button>
              }
            />
          ) : viewMode === "map" ? (
            <>
              {searchError ? <div role="alert" className="mb-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-muted-foreground">{t("search.previousResults")} <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setRefreshToken((value) => value + 1)}>{t("search.retry")}</Button></div> : null}
              <React.Suspense fallback={<div className="h-[400px] animate-pulse rounded-xl bg-muted/40" />}>
              <DynamicPropertyMap properties={results} />
              </React.Suspense>
            </>
          ) : (
            <>
              {searchError ? <div role="alert" className="mb-3 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-muted-foreground">{t("search.previousResults")} <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setRefreshToken((value) => value + 1)}>{t("search.retry")}</Button></div> : null}
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {results.map((p) => (
                <PropertyCardAdapter key={p.id} property={p} />
              ))}
              </div>
            </>
          )}

          {total > pageSize && (
            <nav
              className="mt-8 flex flex-wrap items-center justify-center gap-3"
              aria-label={t("search.pagination")}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={loading || page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t("properties.previous")}
              </Button>
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {t("properties.pageOf", { x: page, y: Math.max(1, Math.ceil(total / pageSize)) })}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || page * pageSize >= total}
                onClick={() => setPage((current) => current + 1)}
              >
                {t("properties.next")}
              </Button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
