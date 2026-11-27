import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Vitest configuration for NetLodge API unit + mocked-integration tests.
 *
 * Scope:
 *   - Unit tests of pure functions (validation, errors, response, paystack
 *     fee math, HMAC signature verification).
 *   - Mocked authorization-helper tests (Supabase client is mocked — no DB).
 *
 * Out of scope (run separately via scripts/tests/run-*.sh against a live env):
 *   - HTTP integration tests that need a running Next.js server + TEST Supabase.
 *   - E2E tests that need real Paystack/Upstash.
 *
 * The HTTP integration tests in scripts/tests/*.test.ts are EXCLUDED from
 * Vitest discovery: they use a custom `check()` runner via `npx tsx`, are not
 * written as Vitest suites, and require .env.local + a live server. They are
 * documented in API_PHASE_1A_TEST_ENVIRONMENT.md and run via the shell runners.
 */
export default defineConfig({
  test: {
    // Discover Vitest-format tests under src/__tests__/ (unit + mocked-authz)
    // and src/__tests__/integration/ (BLOCKED stubs that document live-env scenarios).
    include: [
      "src/__tests__/**/*.test.ts",
      "src/lib/**/__tests__/**/*.test.ts",
    ],
    exclude: ["node_modules/**", "scripts/tests/**", ".next/**"],
    environment: "node",
    globals: false,
    reporters: ["default"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "./coverage",
      include: [
        "src/lib/api/validation.ts",
        "src/lib/api/errors.ts",
        "src/lib/api/response.ts",
        "src/lib/api/rate-limit.ts",
        "src/lib/auth/authorization.ts",
        "src/lib/paystack/server.ts",
      ],
      exclude: ["src/**/__tests__/**", "src/**/*.test.ts"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
