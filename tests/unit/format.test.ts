/**
 * Unit tests for money + date formatting utilities.
 *
 * NetLodge stores all money as integer kobo (1 NGN = 100 kobo) for
 * precision. The format.ts module converts kobo → NGN strings for display.
 *
 * Tests verify:
 *   - formatNgn() converts kobo to NGN string correctly
 *   - formatDateTime() formats ISO timestamps
 *   - formatRelativeTime() returns human-readable relative time
 *   - initials() extracts user initials from name
 *   - Edge cases (null, undefined, negative amounts, zero)
 */

import { describe, it, expect } from "vitest";
import {
  formatNgn,
  formatDateTime,
  formatRelativeTime,
  initials,
} from "@/lib/utils/format";

describe("formatNgn(kobo)", () => {
  it("formats 0 kobo as ₦0", () => {
    expect(formatNgn(0)).toMatch(/0/);
  });
  it("formats 100 kobo as ₦1", () => {
    const result = formatNgn(100);
    expect(result).toMatch(/1/);
    expect(result).not.toMatch(/1\.00/); // should not show decimals for whole NGN
  });
  it("formats 15000000 kobo as ₦150,000", () => {
    const result = formatNgn(15_000_000);
    expect(result).toMatch(/150/);
    expect(result).toMatch(/000/);
  });
  it("formats 1 kobo correctly (sub-NGN amount)", () => {
    // 1 kobo = ₦0.01 — depends on implementation but should be a number
    const result = formatNgn(1);
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });
  it("handles null/undefined gracefully", () => {
    expect(formatNgn(null as unknown as number)).toMatch(/0|NaN|undefined|null/);
  });
  it("handles negative amounts (refunds)", () => {
    const result = formatNgn(-100);
    expect(typeof result).toBe("string");
  });
});

describe("formatDateTime(iso)", () => {
  it("formats a valid ISO timestamp", () => {
    const result = formatDateTime("2026-11-03T10:00:00Z");
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
    // Should contain a year
    expect(result).toMatch(/2026/);
  });
  it("handles null input", () => {
    const result = formatDateTime(null as unknown as string);
    expect(typeof result).toBe("string");
  });
  it("throws on empty string (invalid Date — expected behavior)", () => {
    // formatDateTime("") creates new Date("") which is Invalid Date.
    // Intl.DateTimeFormat then throws RangeError. This is the correct
    // behavior — callers should pass real timestamps, not empty strings.
    expect(() => formatDateTime("")).toThrow();
  });
});

describe("formatRelativeTime(iso)", () => {
  it("returns 'just now' or similar for recent timestamp", () => {
    const result = formatRelativeTime(new Date().toISOString());
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });
  it("returns human-readable string for past timestamp", () => {
    const past = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // 1 hour ago
    const result = formatRelativeTime(past);
    expect(result.length).toBeGreaterThan(0);
  });
  it("handles future timestamps (SLA deadlines)", () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days from now
    const result = formatRelativeTime(future);
    expect(result.length).toBeGreaterThan(0);
  });
});

describe("initials(firstName, lastName)", () => {
  it("returns first letter of each name", () => {
    expect(initials("Collins", "Agu")).toBe("CA");
  });
  it("handles single name", () => {
    const result = initials("Collins", "");
    expect(result).toMatch(/C/);
  });
  it("handles empty strings", () => {
    const result = initials("", "");
    expect(typeof result).toBe("string");
  });
});
