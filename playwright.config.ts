import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright configuration for NetLodge.
 *
 * E2E tests cover critical user journeys:
 *   - Homepage loads + search works
 *   - Auth pages render (login, register)
 *   - Property directory + detail pages
 *   - Public legal pages (terms, privacy)
 *
 * Authenticated journeys (booking, payment, admin) are NOT covered here
 * because they require live Supabase + Paystack test mode. They live in
 * tests/e2e/authenticated/ and require environment variables to be set.
 *
 * Run E2E:        bun run test:e2e
 * Run with UI:    bun run test:e2e:ui
 * Run specific:   bun run test:e2e tests/e2e/homepage.spec.ts
 *
 * CI runs E2E against the Vercel preview deployment via the
 * PLAYWRIGHT_BASE_URL environment variable.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "html",
  timeout: 30_000,
  expect: {
    timeout: 5_000,
  },
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 7"] },
    },
  ],
  // Local dev: start Next.js dev server if not already running
  webServer: process.env.CI
    ? undefined
    : {
        command: "bun run dev",
        url: "http://localhost:3000",
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
