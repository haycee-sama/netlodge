import { HomeDiscoveryHero } from "@/components/public/home-discovery-hero";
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
  HomeFeaturedSection,
  HomeLandlordCtaSection,
  HomeStudentBenefitsSection,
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
      <HomeDiscoveryHero
        stats={{
          publishedProperties: stats?.publishedProperties ?? 0,
          universities: stats?.universities ?? 0,
        }}
        featuredImage={featured[0]?.property_images?.[0]?.public_url ?? null}
      />

      <div className="bg-background">
        <HomeWhereWeAreSection universities={(liveUniversities ?? []).map((u) => ({
          id: u.id,
          name: u.name,
          short_name: u.short_name,
          slug: u.slug,
          city: u.city,
          state: u.state,
          total_listings: u.totalListings,
        }))} />
        <HomeFeaturedSection properties={featured} />
        <HomeCategoriesSection />
        <HomeStudentBenefitsSection />
        <HomeTrustSection />
        <HomeLandlordCtaSection />
        <HomeFaqsSection />
        <HomeFinalCtaSection />
      </div>
    </>
  );
}
