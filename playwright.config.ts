import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright config for the API-4-2 docs browser regression test.
 *
 * The docs site is pure static HTML under public/api-docs/. A tiny dependency-
 * free static server (e2e/_static_server.mjs) hosts it for the render spec.
 * No Next.js server is required — this isolates the docs-render regression
 * from the app build.
 *
 * Run: npx playwright test
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "line" : "list",
  use: {
    baseURL: "http://127.0.0.1:4319",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node e2e/_static_server.mjs",
    port: 4319,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
