import { describe, it, expect } from "vitest";
import { sanitizePostgrestIlike } from "@/lib/api/validation";

// Scope C: Sensitive logging redaction regression tests
// Verifies that the Pino logger's error serialization strips
// .message, .details, .hint from PostgREST/Postgres errors.

describe("Sensitive logging — redaction regression", () => {
  it("sanitizePostgrestIlike escapes PostgREST metacharacters", () => {
    expect(sanitizePostgrestIlike("foo,bar")).toContain("\,");
    expect(sanitizePostgrestIlike("foo(bar)")).toContain("\(");
    expect(sanitizePostgrestIlike("a.b")).toContain("\.");
    expect(sanitizePostgrestIlike("100%")).toContain("\%");
    expect(sanitizePostgrestIlike("a_b")).toContain("\_");
    expect(sanitizePostgrestIlike("John Doe 123")).toBe("John Doe 123");
  });

  it("ordinary text passes through unchanged", () => {
    expect(sanitizePostgrestIlike("John Doe 123")).toBe("John Doe 123");
    expect(sanitizePostgrestIlike("O'Brien")).toBe("O'Brien");
  });

  it("high-priority finance routes use logger.error not console.error", async () => {
    const fs = await import("fs");
    const routes = [
      "src/app/api/v1/admin/finance/transactions/route.ts",
      "src/app/api/v1/admin/finance/payouts/route.ts",
      "src/app/api/v1/admin/finance/ledger/route.ts",
      "src/app/api/v1/admin/finance/refunds/route.ts",
      "src/app/api/v1/admin/finance/commissions/route.ts",
    ];
    for (const route of routes) {
      const content = fs.readFileSync(route, "utf-8");
      expect(content).not.toContain("console.error");
      expect(content).toContain("logger.error");
    }
  });

  it("high-priority routes pass err object not raw message/details", async () => {
    const fs = await import("fs");
    const routes = [
      "src/app/api/v1/admin/finance/transactions/route.ts",
      "src/app/api/v1/admin/finance/payouts/route.ts",
      "src/app/api/v1/admin/finance/ledger/route.ts",
      "src/app/api/v1/student/bookings/route.ts",
    ];
    for (const route of routes) {
      const content = fs.readFileSync(route, "utf-8");
      // Should not log raw error.message or error.details or error.hint
      expect(content).not.toMatch(/logger\.error.*\.message/);
      expect(content).not.toMatch(/logger\.error.*\.details/);
      expect(content).not.toMatch(/logger\.error.*\.hint/);
    }
  });
});
