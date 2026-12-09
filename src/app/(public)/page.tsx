import * as React from "react";
import Link from "next/link";
import { SafeImage } from "@/components/shared/safe-image";
import { BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroSearch } from "@/components/public/hero-search";
import { HeroIntro } from "@/components/public/hero-intro";
import {
  fetchPropertiesServer,
  fetchUniversitiesServer,
  fetchHomepageStatsServer,
  fetchPublishedTestimonialsServer,
} from "@/lib/supabase/property-server";
import {
  HomeCategoriesSection,
  HomeTrustSection,
  HomeFaqsSection,
  HomeFinalCtaSection,
  HomeWhereWeAreSection,
  HomeFeaturedPropertyBadge,
  HomeFeaturedSection,
  HomeFreshCarouselSection,
  HomeStudentBenefitsSection,
  HomeLandlordCtaSection,
  HomeHowItWorksCtaSection,
  HomeTestimonialsSection,
} from "@/components/public/home-sections";

export const metadata = {
  title: "NetLodge — Verified student accommodation in Nigeria",
  description: "Book the actual room you'll live in — not just the building. NetLodge lists verified rooms around UNILAG, UNN and other Nigerian universities, with real photos, transparent pricing and backend-confirmed payments.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const { data: liveProperties } = await fetchPropertiesServer({ page: 1, pageSize: 10 });
  const { data: liveUniversities } = await fetchUniversitiesServer();
  const { data: stats } = await fetchHomepageStatsServer();
  const { data: testimonials } = await fetchPublishedTestimonialsServer(6);

  const featured = (liveProperties ?? []).slice(0, 6);

  // "Fresh on NetLodge" carousel — recently added properties, sorted by
  // created_at descending. The prior code used slice(6, 11) which returned
  // an empty array whenever fewer than 7 properties existed (the QA found
  // the carousel rendering with zero slides). Now we sort the full list by
  // recency and take up to 6 — the carousel always has content as long as
  // there's at least 1 property.
  const carouselItems = (liveProperties ?? [])
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 6);

  return (
    <>
      {/* ----------------------------------------------------------- Hero */}
      <section className="relative isolate overflow-hidden border-b border-border/70 bg-[radial-gradient(ellipse_at_82%_16%,rgba(212,170,92,.17),transparent_28%),linear-gradient(180deg,#f5f4eb_0%,var(--background)_78%)] dark:bg-[radial-gradient(ellipse_at_82%_16%,rgba(212,170,92,.08),transparent_28%),linear-gradient(180deg,#152b26_0%,var(--background)_78%)]">
        <div className="absolute inset-0 bg-grid-pattern opacity-50" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <HeroIntro stats={{
              verifiedProperties: stats?.verifiedProperties ?? 0,
              totalRooms: stats?.availableRooms ?? 0,
              universities: stats?.universities ?? 0,
            }} />
            <div className="relative">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] border border-emerald-950/10 bg-gradient-to-br from-primary/10 via-card to-muted shadow-[0_28px_80px_-34px_rgba(8,38,31,.55)]">
                {/* Featured property image or clean gradient — no generic icon */}
                {featured[0]?.property_images?.[0]?.public_url ? (
                  <SafeImage
                    src={featured[0].property_images[0].public_url}
                    alt={featured[0].name}
                    fill
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    className="object-cover"
                    priority
                  />
                ) : (
                  <div className="absolute inset-0 bg-grid-pattern opacity-40" aria-hidden />
                )}
                {featured[0] && (
                  <div className="absolute inset-x-4 bottom-4 rounded-2xl border border-border/70 bg-background/95 p-4 shadow-xl backdrop-blur-xl sm:inset-x-5 sm:bottom-5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
                        <BadgeCheck className="h-5 w-5" aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {featured[0].name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {featured[0].city}
                          <HomeFeaturedPropertyBadge verified={featured[0].verification_status === "approved"} />
                        </p>
                      </div>
                      <Button asChild size="sm" variant="outline" className="ml-auto shrink-0">
                        <Link href={`/properties/${featured[0].slug}`}>View</Link>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Search bar */}
          <div className="relative z-10 -mb-12 mt-12">
            <HeroSearch />
          </div>
        </div>
      </section>

      <div className="h-8" aria-hidden />

      {/* ------------------------------------------------- Where we are */}
      <HomeWhereWeAreSection universities={(liveUniversities ?? []).map((u) => ({
        id: u.id,
        name: u.name,
        short_name: u.short_name,
        slug: u.slug,
        city: u.city,
        state: u.state,
        verification_status: (u as any).verification_status,
      }))} />

      {/* ----------------------------------------------- Accommodation types */}
      <HomeCategoriesSection />

      {/* ------------------------------------------------- Featured listings */}
      <HomeFeaturedSection properties={featured} />

      {/* --------------------------------------------- Manually-controlled carousel */}
      <HomeFreshCarouselSection properties={carouselItems} />

      {/* ----------------------------------------------- Verification & trust */}
      <HomeTrustSection />

      {/* ------------------------------------------------- Student benefits */}
      <HomeStudentBenefitsSection />

      {/* ---------------------------------------------- Landlord onboarding */}
      <HomeLandlordCtaSection />

      {/* ------------------------------------------------------- Testimonials */}
      <HomeTestimonialsSection
        testimonials={(testimonials ?? []).map((tm: any) => ({
          id: tm.id,
          quote: tm.quote,
          rating: tm.rating,
          authorName: tm.authorName,
          authorRole: tm.authorRole,
          authorUniversity: tm.authorUniversity,
          authorLevel: tm.authorLevel,
        }))}
      />

      {/* ------------------------------------------------------- How it works CTA */}
      <HomeHowItWorksCtaSection hasTestimonials={!!(testimonials && testimonials.length > 0)} />

      {/* -------------------------------------------------------------- FAQs */}
      <HomeFaqsSection />

      {/* ---------------------------------------------------------- CTA band */}
      <HomeFinalCtaSection />
    </>
  );
}
