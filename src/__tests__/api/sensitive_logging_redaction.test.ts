import { describe, it, expect } from "vitest";
import { sanitizePostgrestIlike } from "@/lib/api/validation";

describe("Sensitive logging — redaction regression", () => {
  it("sanitizePostgrestIlike escapes PostgREST metacharacters", () => {
    expect(sanitizePostgrestIlike("foo,bar")).toContain("\\,");
    expect(sanitizePostgrestIlike("foo(bar)")).toContain("\\(");
    expect(sanitizePostgrestIlike("a.b")).toContain("\\.");
    expect(sanitizePostgrestIlike("100%")).toContain("\\%");
    expect(sanitizePostgrestIlike("a_b")).toContain("\\_");
    expect(sanitizePostgrestIlike("John Doe 123")).toBe("John Doe 123");
  });

  it("all high-priority routes use logger.error not console.error", async () => {
    const fs = require("fs");
    const routes = [
      "src/app/api/v1/admin/finance/transactions/route.ts",
      "src/app/api/v1/admin/finance/payouts/route.ts",
      "src/app/api/v1/admin/finance/ledger/route.ts",
      "src/app/api/v1/admin/finance/refunds/route.ts",
      "src/app/api/v1/admin/finance/commissions/route.ts",
      "src/app/api/v1/admin/verification/cases/route.ts",
      "src/app/api/v1/admin/verification/cases/[id]/route.ts",
      "src/app/api/v1/admin/verification/cases/[id]/approve/route.ts",
      "src/app/api/v1/admin/verification/cases/[id]/reject/route.ts",
      "src/app/api/v1/admin/verification/cases/[id]/request-correction/route.ts",
      "src/app/api/v1/admin/users/[id]/route.ts",
      "src/app/api/v1/admin/users/[id]/status/route.ts",
      "src/app/api/v1/admin/system-health/route.ts",
      "src/app/api/v1/admin/operations/overview/route.ts",
    ];
    for (const route of routes) {
      const content = fs.readFileSync(route, "utf-8");
      expect(content).not.toContain("console.error");
      expect(content).toContain("logger.error");
    }
  });

  it("no logger.error call in any route logs raw .message, .details or .hint", async () => {
    const fs = require("fs");
    const path = require("path");
    function walkDir(dir: string): string[] {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...walkDir(fullPath));
        } else if (entry.name.endsWith("route.ts") && !entry.name.includes(".test.")) {
          results.push(fullPath);
        }
      }
      return results;
    }
    const files = walkDir("src/app/api");
    for (const file of files) {
      const content = fs.readFileSync(file, "utf-8");
      const lines = content.split("\n");
      for (const line of lines) {
        if (line.includes("logger.error") && !line.trim().startsWith("//")) {
          expect(line).not.toMatch(/\.message/);
          expect(line).not.toMatch(/\.details/);
          expect(line).not.toMatch(/\.hint/);
        }
      }
    }
  });
});
