"use client";

import * as React from "react";
import Link from "next/link";
import { Search, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/context";

interface HomepageStats {
  publishedProperties?: number;
  totalRooms?: number;
  universities?: number;
}

/**
 * Client-side hero intro for the homepage. The homepage page.tsx is a server
 * component (it fetches data server-side), so the translatable hero text is
 * extracted into this client component which uses the useI18n() hook.
 */
export function HeroIntro({ stats }: { stats: HomepageStats }) {
  const { t } = useI18n();

  return (
    <div className="space-y-7 pb-20 sm:pb-0">
      <Badge variant="outline" className="gap-1.5 border-primary/30 bg-primary/5 text-primary">
        <Sparkles className="h-3.5 w-3.5" aria-hidden />
        {t("hero.servingArea")}
      </Badge>
      <h1 className="max-w-2xl font-display text-4xl font-extrabold leading-[1.06] tracking-[-.045em] text-balance sm:text-5xl lg:text-[4.25rem]">
        {t("hero.titlePrefix")} <span className="text-gradient-brand">{t("hero.titleHighlight")}</span> {t("hero.titleSuffix")}
      </h1>
      <p className="max-w-xl text-base leading-7 text-muted-foreground text-pretty sm:text-lg sm:leading-8">
        {t("hero.subtitle")}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild size="lg">
          <Link href="/search">
            <Search className="mr-2 h-4 w-4" aria-hidden />
            {t("hero.browse")}
          </Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href="/register">
            {t("hero.listProperty")}
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
          </Link>
        </Button>
      </div>
      <dl className="grid max-w-lg grid-cols-3 gap-3 border-t border-border/70 pt-5 text-sm sm:gap-5 sm:text-base">
        <div className="space-y-0.5 min-w-0">
          <dt className="text-muted-foreground text-xs sm:text-sm truncate">{t("hero.stats.verifiedProperties")}</dt>
          <dd className="font-display text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{stats?.publishedProperties ?? 0}</dd>
        </div>
        <div className="space-y-0.5 min-w-0">
          <dt className="text-muted-foreground text-xs sm:text-sm truncate">{t("hero.stats.availableRooms")}</dt>
          <dd className="font-display text-xl font-bold tabular-nums sm:text-2xl">{stats?.totalRooms ?? 0}</dd>
        </div>
        <div className="space-y-0.5 min-w-0">
          <dt className="text-muted-foreground text-xs sm:text-sm truncate">{t("nav.universities")}</dt>
          <dd className="font-display text-xl font-bold tabular-nums sm:text-2xl">{stats?.universities ?? 0}</dd>
        </div>
      </dl>
    </div>
  );
}
