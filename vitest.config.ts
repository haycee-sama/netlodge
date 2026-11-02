import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Vitest configuration for NetLodge.
 *
 * - Environment: jsdom (for React component tests)
 * - Setup: vitest.setup.ts (jest-dom matchers, global mocks)
 * - Alias: @ → src/ (matches tsconfig paths)
 * - Coverage: disabled by default (enable with --coverage flag)
 *
 * Run unit tests:   bun run test:unit
 * Run with UI:      bun run test:unit:ui
 * Run with coverage: bun run test:unit:coverage
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: [
      "tests/unit/**/*.test.{ts,tsx}",
      "tests/unit/**/*.spec.{ts,tsx}",
    ],
    exclude: ["node_modules", ".next", "tests/e2e/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/lib/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
      exclude: ["**/*.d.ts", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
