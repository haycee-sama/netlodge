/**
 * Vitest setup file — runs before each test file.
 *
 * - Registers @testing-library/jest-dom matchers (toBeInTheDocument, etc.)
 * - Mocks window.matchMedia (used by use-mobile hook)
 * - Mocks IntersectionObserver (used by some Radix components)
 * - Mocks ResizeObserver (used by recharts and others)
 */

import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// matchMedia mock (required by use-mobile.ts and next-themes)
if (!window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

// IntersectionObserver mock (required by some Radix UI components)
class MockIntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly thresholds = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn().mockReturnValue([]);
}

if (!global.IntersectionObserver) {
  global.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
}

// ResizeObserver mock (required by recharts)
class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

if (!global.ResizeObserver) {
  global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

// Suppress React 19 act() warnings in test output
const originalError = console.error;
console.error = (...args: unknown[]) => {
  const msg = String(args[0] ?? "");
  if (msg.includes("not wrapped in act")) return;
  originalError(...args);
};
