"use client";

import Link from "next/link";
import { ArrowUpRight, BadgeCheck, MapPin, Sparkles } from "lucide-react";
import { HeroSearch } from "@/components/public/hero-search";
import { useI18n } from "@/lib/i18n/context";

interface HomepageStats {
  publishedProperties?: number;
  universities?: number;
}

const imageA = "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1500&q=85";
const imageB = "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=900&q=85";
const imageC = "https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=900&q=85";

export function HomeDiscoveryHero({ stats, featuredImage }: { stats: HomepageStats; featuredImage?: string | null }) {
  const { t } = useI18n();
  const primaryImage = featuredImage || imageA;

  return (
    <section className="relative overflow-hidden bg-[#f4f0e7] text-[#18382e] dark:bg-[#10231d] dark:text-[#f5f1e8]">
      <div className="pointer-events-none absolute -left-40 top-0 h-[32rem] w-[32rem] rounded-full bg-[#d9c49a]/25 blur-3xl" aria-hidden />
      <div className="relative mx-auto max-w-[90rem] px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14 lg:px-10 lg:pb-20 lg:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-[0.88fr_1.12fr] lg:gap-12">
          <div className="relative z-10 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#315b49]/20 bg-white/60 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#315b49] dark:border-white/15 dark:bg-white/5 dark:text-[#d7c49b]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              A better way to find your place
            </div>
            <h1 className="mt-7 max-w-[12ch] font-display text-[2.85rem] font-semibold leading-[0.98] tracking-[-0.055em] text-balance sm:text-6xl lg:text-[4.7rem]">
              {t("hero.titlePrefix")} <span className="font-normal italic text-[#a4773e] dark:text-[#d9bd88]">{t("hero.titleHighlight")}</span> {t("hero.titleSuffix")}
            </h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-[#52665b] dark:text-[#c0c9c1] sm:text-lg sm:leading-8">
              {t("hero.subtitle")}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <Link href="/universities" className="inline-flex items-center gap-2 text-sm font-semibold text-[#234d3c] underline decoration-[#b99b68] decoration-2 underline-offset-4 transition hover:text-[#a4773e] dark:text-[#e4d5b8]">
                Explore university areas <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
              <span className="h-1 w-1 rounded-full bg-[#b99b68]" aria-hidden />
              <Link href="/register" className="text-sm font-semibold text-[#52665b] transition hover:text-[#a4773e] dark:text-[#c0c9c1]">
                {t("hero.listProperty")}
              </Link>
            </div>
            <div className="mt-9 flex flex-wrap gap-x-7 gap-y-3 border-t border-[#315b49]/15 pt-5 dark:border-white/15">
              <div>
                <p className="font-display text-2xl font-semibold tabular-nums">{(stats?.publishedProperties ?? 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.13em] text-[#718176] dark:text-[#a9b6ac]">{t("hero.stats.verifiedProperties")}</p>
              </div>
              <div>
                <p className="font-display text-2xl font-semibold tabular-nums">{(stats?.universities ?? 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.13em] text-[#718176] dark:text-[#a9b6ac]">{t("nav.universities")}</p>
              </div>
              <div className="flex items-center gap-2 text-sm font-medium text-[#52665b] dark:text-[#c0c9c1]">
                <BadgeCheck className="h-5 w-5 text-[#a4773e]" aria-hidden />
                Verified accommodation
              </div>
            </div>
          </div>

          <div className="relative min-w-0">
            <div className="grid h-[390px] grid-cols-[1.12fr_0.88fr] grid-rows-2 gap-3 sm:h-[510px] sm:gap-4">
              <div className="relative row-span-2 overflow-hidden rounded-[1.8rem] bg-[#d7d0c2] shadow-[0_30px_80px_-40px_rgba(20,45,34,.6)] sm:rounded-[2.2rem]">
                <div className="absolute inset-0 bg-cover bg-center transition-transform duration-700 hover:scale-[1.03]" style={{ backgroundImage: `url("${primaryImage}")` }} />
                <div className="absolute inset-0 bg-gradient-to-t from-[#14271f]/65 via-transparent to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 text-white sm:bottom-7 sm:left-7">
                  <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/75">Find your next chapter</p>
                  <p className="mt-2 max-w-[12ch] font-display text-2xl font-semibold leading-tight sm:text-3xl">A space that feels like yours.</p>
                </div>
              </div>
              <div className="relative overflow-hidden rounded-[1.5rem] bg-[#d7d0c2] shadow-lg sm:rounded-[1.8rem]">
                <div className="absolute inset-0 bg-cover bg-center transition-transform duration-700 hover:scale-[1.04]" style={{ backgroundImage: `url("${imageB}")` }} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                <span className="absolute bottom-4 left-4 rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-semibold text-[#234d3c]"><MapPin className="mr-1 inline h-3 w-3" aria-hidden /> Thoughtful spaces</span>
              </div>
              <div className="relative overflow-hidden rounded-[1.5rem] bg-[#d7d0c2] shadow-lg sm:rounded-[1.8rem]">
                <div className="absolute inset-0 bg-cover bg-center transition-transform duration-700 hover:scale-[1.04]" style={{ backgroundImage: `url("${imageC}")` }} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                <span className="absolute bottom-4 left-4 rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-semibold text-[#234d3c]">Made for student life</span>
              </div>
            </div>
            <div className="absolute -bottom-7 left-4 right-4 z-10 rounded-2xl border border-white/70 bg-white p-3 shadow-[0_22px_60px_-30px_rgba(20,45,34,.55)] dark:border-white/10 dark:bg-[#1d3028] sm:-bottom-8 sm:left-8 sm:right-8 sm:p-4">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[#234d3c] dark:text-[#f1eadc]">Find a place that fits</span>
                <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#8b958d]">Explore stays</span>
              </div>
              <HeroSearch className="border-0 bg-transparent p-0 shadow-none" />
            </div>
          </div>
        </div>
        <div className="mt-16 flex items-center justify-between gap-4 border-t border-[#315b49]/15 pt-5 text-xs text-[#718176] dark:border-white/15 dark:text-[#a9b6ac] sm:mt-20">
          <span>Discover accommodation around the campuses that matter to you.</span>
          <Link href="/search" className="shrink-0 font-semibold text-[#234d3c] hover:text-[#a4773e] dark:text-[#e4d5b8]">Browse all stays <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" aria-hidden /></Link>
        </div>
      </div>
    </section>
  );
}
