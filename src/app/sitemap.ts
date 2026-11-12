import type { MetadataRoute } from "next";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl } from "@/lib/config/site";

const SITE_URL = getSiteUrl();

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPages: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: new Date(), changeFrequency: "daily", priority: 1.0 },
    { url: `${SITE_URL}/search`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/universities`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/properties`, lastModified: new Date(), changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/how-it-works`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/safety`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/help`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/contact`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE_URL}/terms`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/cookies`, lastModified: new Date(), changeFrequency: "yearly", priority: 0.3 },
  ];

  try {
    const supabase = await createClient();

    // Universities — all rows (RLS allows anon to read all).
    const { data: universities } = await supabase
      .from("universities")
      .select("slug, name")
      .not("slug", "is", null);

    // Properties — only published (RLS filters to status='published' for anon).
    const { data: properties } = await supabase
      .from("properties")
      .select("slug, name, updated_at")
      .not("slug", "is", null);

    // Units — only units of published properties (RLS filters).
    const { data: units } = await supabase
      .from("units")
      .select("id, property_id");

    const universityPages: MetadataRoute.Sitemap = (universities ?? [])
      .filter((u: { slug: string | null }) => !!u.slug)
      .map((u: { slug: string; name: string }) => ({
        url: `${SITE_URL}/universities/${u.slug}`,
        lastModified: new Date(),
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));

    const propertyPages: MetadataRoute.Sitemap = (properties ?? [])
      .filter((p: { slug: string | null }) => !!p.slug)
      .map((p: { slug: string; name: string; updated_at: string }) => ({
        url: `${SITE_URL}/properties/${p.slug}`,
        lastModified: p.updated_at ? new Date(p.updated_at) : new Date(),
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));

    const unitPages: MetadataRoute.Sitemap = (units ?? [])
      .filter((u: { id: string; property_id: string }) => !!u.id)
      .map((u: { id: string }) => ({
        url: `${SITE_URL}/rooms/${u.id}`,
        lastModified: new Date(),
        changeFrequency: "weekly" as const,
        priority: 0.6,
      }));

    return [...staticPages, ...universityPages, ...propertyPages, ...unitPages];
  } catch {
    return staticPages;
  }
}
