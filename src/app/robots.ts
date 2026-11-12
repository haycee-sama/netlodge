import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/config/site";

const SITE_URL = getSiteUrl();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // F-05: do not disallow any paths here. Role-based routes
        // (/admin, /landlord, /student, /manager, /agent) are already
        // protected by server-side auth middleware and are not indexable
        // by crawlers (each route group sets robots: { index: false } in
        // its layout metadata). Announcing paths in robots.txt only
        // serves to disclose the role hierarchy to attackers.
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
