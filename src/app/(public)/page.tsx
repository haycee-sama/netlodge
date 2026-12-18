import { SafeImage } from "@/components/shared/safe-image";
import { Building2 } from "lucide-react";
import { HeroSearch } from "@/components/public/hero-search";
import { HeroIntro } from "@/components/public/hero-intro";
import {
  fetchPropertiesServer,
  fetchUniversitiesServer,
  fetchHomepageStatsServer,
} from "@/lib/supabase/property-server";
import {
  HomeCategoriesSection,
  HomeTrustSection,
  HomeFaqsSection,
  HomeFinalCtaSection,
  HomeWhereWeAreSection,
  HomeFeaturedPropertyBadge,
  HomeSponsoredBadge,
  HomeFeaturedSection,
  HomeLandlordCtaSection,
  HomeStudentBenefitsSection,
  HomeFeaturedViewButton,
} from "@/components/public/home-sections";

export const metadata = {
  title: "NetLodge — Student accommodation in Nigeria", 
  description: "Find student accommodation near Nigerian universities. Compare room details, availability and listing photos, review the price breakdown, and pay securely through Paystack.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const { data: premiumProperties } = await fetchPropertiesServer({ page: 1, pageSize: 6, premiumOnly: true });
  const { data: liveUniversities } = await fetchUniversitiesServer();
  const { data: stats } = await fetchHomepageStatsServer();

  // The homepage is reserved for active, approved premium placements.
  // Ordinary verified listings remain discoverable through /properties.
  const featured = premiumProperties ?? [];

  return (
    <>
      {/* ----------------------------------------------------------- Hero */}
      <section className="relative isolate overflow-hidden border-b border-emerald-950/10 bg-[#f5f3eb] dark:bg-[#14251f]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_12%_8%,rgba(14,92,67,.10),transparent_36%),radial-gradient(ellipse_at_88%_22%,rgba(193,151,79,.15),transparent_32%)]" aria-hidden />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" aria-hidden />
        <div className="relative mx-auto max-w-[88rem] px-4 pb-20 pt-12 sm:px-6 sm:pb-24 sm:pt-16 lg:px-10 lg:pb-28 lg:pt-20">
          <div className={featured[0] ? "grid items-center gap-10 lg:grid-cols-2" : "grid items-center gap-10 lg:grid-cols-1"}>
            <HeroIntro stats={{
              publishedProperties: stats?.publishedProperties ?? 0,
              universities: stats?.universities ?? 0,
            }} />
            <div className={featured[0] ? "relative" : "hidden"}>
              <div className="group relative aspect-[4/3] overflow-hidden rounded-[2rem] border border-emerald-950/10 bg-[#e9e5d9] shadow-[0_34px_90px_-42px_rgba(8,38,31,.6)]">
                {/* Featured property image or clean gradient — no generic icon */}
                {featured[0]?.property_images?.[0]?.public_url ? (
                  <SafeImage
                    src={featured[0].property_images[0].public_url}
                    alt={featured[0].name}
                    fill
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
                    priority
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-grid-pattern"><Building2 className="h-20 w-20 text-primary/20" aria-hidden /></div>
                )}
                {featured[0] && (
                  <div className="absolute inset-x-4 bottom-4 rounded-2xl border border-border/70 bg-background/95 p-4 shadow-xl backdrop-blur-xl sm:inset-x-5 sm:bottom-5">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <HomeSponsoredBadge />
                        <p className="truncate text-sm font-semibold">{featured[0].name}</p>
                        <p className="text-xs text-muted-foreground">
                          {featured[0].city}
                          <HomeFeaturedPropertyBadge status={featured[0].verification_status} />
                        </p>
                      </div>
                      <HomeFeaturedViewButton href={`/properties/${featured[0].slug}`} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Search bar */}
          <div className="relative z-10 -mb-12 mt-10 sm:mt-14">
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
        total_listings: u.totalListings,
      }))} />

      {/* ------------------------------------------------- Featured listings */}
      <HomeFeaturedSection properties={featured.slice(1)} />

      {/* ----------------------------------------------- Accommodation types */}
      <HomeCategoriesSection />

      {/* ----------------------------------------------- Student experience */}
      <HomeStudentBenefitsSection />

      {/* ----------------------------------------------- Verification & trust */}
      <HomeTrustSection />

      {/* ---------------------------------------------- Landlord onboarding */}
      <HomeLandlordCtaSection />

      {/* -------------------------------------------------------------- FAQs */}
      <HomeFaqsSection />

      {/* ---------------------------------------------------------- CTA band */}
      <HomeFinalCtaSection />
    </>
  );
}
