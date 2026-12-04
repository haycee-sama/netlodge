import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: false,
  // Suppress the X-Powered-By header (F-06)
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    // Cache optimized images at the edge for 24 hours. The default (60s)
    // causes high TTFB on every request because Vercel re-optimizes the
    // image. With 86400s, the first request optimizes and caches; all
    // subsequent requests for the same image (same URL + size + format)
    // are served from the edge cache instantly.
    minimumCacheTTL: 86400,
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      // Allow Supabase Storage URLs for property images
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "*.supabase.in" },
      // Allow Unsplash URLs — used by seed property images (migration 0016)
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  allowedDevOrigins: ["*.space-z.ai", "*.chatglm.cn", "127.0.0.1", "localhost"],
  // Security headers — applied to all responses
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: process.env.NODE_ENV === "production" ? "DENY" : "SAMEORIGIN" },
          { key: "X-XSS-Protection", value: "1; mode=block" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // HSTS — only effective over HTTPS (Vercel enforces HTTPS by default)
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
          // Content-Security-Policy (F-01) — restricts script/object/img/connect
          // sources. 'unsafe-inline' for scripts is required for Next.js
          // hydration. 'unsafe-eval' is required in both dev and prod because
          // Next.js Turbopack uses eval() for module loading even in production.
          // vercel.live is included for Vercel's live preview/feedback overlay.
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://js.paystack.co https://widget.cloudinary.com https://vercel.live; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://www.google-analytics.com https://api.paystack.co https://liberal-thrush-242079.upstash.io https://vercel.live; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" },
          // Cross-origin isolation headers (F-07)
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          // COEP: credentialless allows cross-origin resources (Cloudinary,
          // Google Analytics, Paystack) to load without requiring CORP
          // headers from them, while still enabling cross-origin isolation
          // for Spectre-side-channel protection. Falls back gracefully in
          // browsers that don't support it (Safari < 16.4, Firefox < 110).
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
      // API routes + dashboard pages — no caching for personalized data
      {
        source: "/(api|student|landlord|manager|agent|admin)/(.*)",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
    ];
  },
};

export default nextConfig;
