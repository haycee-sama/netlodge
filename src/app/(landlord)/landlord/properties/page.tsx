"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, Plus, Loader2, Search, Eye, Pencil, DoorOpen, Layers, Lock } from "lucide-react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader, EmptyState } from "@/components/shared/page-components";
import { PropertyStatusBadge, VerificationBadge } from "@/components/shared/status-badges";
import { SafeImage } from "@/components/shared/safe-image";
import { Price } from "@/components/shared/price";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/context";
import { fetchLandlordProperties } from "@/lib/supabase/landlord-service";
import { sanitizeError } from "@/lib/utils/error-sanitize";

export default function LandlordPropertiesPage() {
  const { session } = useAuth();
  const { t } = useI18n();
  const [properties, setProperties] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const isSupabaseAuth = session?.authenticated === true;

  React.useEffect(() => {
    if (!isSupabaseAuth) { setLoading(false); return; }
    fetchLandlordProperties().then((res) => {
      if (res.data) setProperties(res.data);
      if (res.error) setError(res.error);
      setLoading(false);
    });
  }, [isSupabaseAuth]);

  const filtered = q
    ? properties.filter((p) => `${p.name} ${p.public_address_line} ${p.city}`.toLowerCase().includes(q.toLowerCase()))
    : properties;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow={t("landlord.properties.eyebrow")}
        title={t("landlord.properties.title")}
        description={t("landlord.properties.description")}
        actions={<Button asChild><Link href="/landlord/properties/new"><Plus className="mr-2 h-4 w-4" aria-hidden />{t("landlord.dashboard.addProperty")}</Link></Button>}
      />

      {!isSupabaseAuth && (
        <Card className="border-warning/30 bg-warning/5">
          <CardContent className="p-3 text-xs text-warning-foreground">
            {t("landlord.properties.signInPrompt")}
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div>
      ) : error ? (
        <EmptyState icon={<Building2 className="h-5 w-5" aria-hidden />} title={t("landlord.properties.couldNotLoad")} description={error} />
      ) : properties.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" aria-hidden />}
          title={t("landlord.properties.noProperties.title")}
          description={t("landlord.properties.noProperties.desc")}
          action={<Button asChild><Link href="/landlord/properties/new"><Plus className="mr-2 h-4 w-4" aria-hidden />{t("landlord.dashboard.addProperty")}</Link></Button>}
        />
      ) : (
        <>
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input type="search" placeholder={t("landlord.properties.searchPlaceholder")} className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          {/* Property cards grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => {
              const totalUnits = p.total_units ?? 0;
              const availableUnits = p.available_units ?? 0;
              const occupiedUnits = p.occupied_units ?? 0;
              const occupancyPct = totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0;
              const coverImage = p.property_images?.[0];

              return (
                <Card key={p.id} className="group overflow-hidden p-0 transition-all hover:shadow-lg hover:-translate-y-0.5">
                  {/* Cover image */}
                  <Link href={`/landlord/properties/${p.id}`} className="block">
                    <div className="relative aspect-[16/10] overflow-hidden bg-muted">
                      {coverImage?.public_url ? (
                        <SafeImage
                          src={coverImage.public_url}
                          alt={coverImage.alt_text || p.name}
                          fill
                          className="object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted-foreground">
                          <Building2 className="h-10 w-10" aria-hidden />
                        </div>
                      )}
                      {/* Status badges overlay */}
                      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                        <PropertyStatusBadge status={p.status} />
                        <VerificationBadge status={p.verification_status} />
                      </div>
                      {/* Lock indicator */}
                      {p.structure_locked && (
                        <div className="absolute right-3 top-3">
                          <Badge variant="outline" className="bg-background/90 backdrop-blur">
                            <Lock className="mr-1 h-3 w-3" /> Locked
                          </Badge>
                        </div>
                      )}
                    </div>
                  </Link>

                  <CardContent className="space-y-3 p-4">
                    {/* Name + location */}
                    <div className="space-y-1">
                      <Link href={`/landlord/properties/${p.id}`} className="font-display text-base font-semibold leading-tight tracking-tight hover:text-primary hover:underline">
                        {p.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">{p.public_address_line}, {p.city}</p>
                    </div>

                    {/* Quick stats */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-muted/50 p-2">
                        <DoorOpen className="mx-auto mb-1 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        <p className="text-sm font-semibold">{totalUnits}</p>
                        <p className="text-[10px] text-muted-foreground">Units</p>
                      </div>
                      <div className="rounded-lg bg-muted/50 p-2">
                        <Layers className="mx-auto mb-1 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        <p className="text-sm font-semibold">{p.total_floors ?? 0}</p>
                        <p className="text-[10px] text-muted-foreground">Floors</p>
                      </div>
                      <div className="rounded-lg bg-muted/50 p-2">
                        <p className="text-sm font-semibold text-success">{availableUnits}</p>
                        <p className="text-[10px] text-muted-foreground">Available</p>
                      </div>
                    </div>

                    {/* Occupancy bar */}
                    {totalUnits > 0 && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span>Occupancy</span>
                          <span>{occupancyPct}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${occupancyPct}%` }} />
                        </div>
                      </div>
                    )}

                    {/* Price range */}
                    <div className="flex items-center justify-between border-t pt-2">
                      <Price
                        minKobo={p.price_from_kobo}
                        maxKobo={p.price_to_kobo || p.price_from_kobo}
                        compact
                        fromLabel
                        suppressFromOnRange
                        period="/yr"
                      />
                    </div>
                  </CardContent>

                  {/* Action buttons */}
                  <CardFooter className="flex gap-2 p-4 pt-0">
                    <Button asChild variant="default" size="sm" className="flex-1">
                      <Link href={`/landlord/properties/${p.id}/rooms`}>
                        <Eye className="mr-1.5 h-3.5 w-3.5" /> View
                      </Link>
                    </Button>
                    <Button asChild variant="outline" size="sm" className="flex-1">
                      <Link href={`/landlord/properties/${p.id}/edit`}>
                        <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                      </Link>
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
