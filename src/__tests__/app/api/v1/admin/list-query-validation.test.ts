import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { querySchema as bookingsQuerySchema } from "@/app/api/v1/admin/bookings/route";
import {
  querySchema as propertiesQuerySchema,
  sanitizePropertySearch,
} from "@/app/api/v1/admin/properties/route";
import { querySchema as reportsQuerySchema } from "@/app/api/v1/admin/review-reports/route";
import { querySchema as reviewsQueueQuerySchema } from "@/app/api/v1/admin/reviews/queue/route";

describe("admin list query validation", () => {
  it("bounds booking filters and page size", () => {
    expect(bookingsQuerySchema.safeParse({}).success).toBe(true);
    expect(bookingsQuerySchema.parse({ limit: "100", status: "confirmed" })).toEqual({
      limit: 100,
      status: "confirmed",
    });
    expect(bookingsQuerySchema.safeParse({ status: "private_table" }).success).toBe(false);
    expect(bookingsQuerySchema.safeParse({ limit: "-1" }).success).toBe(false);
    expect(bookingsQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
  });

  it("validates property status filters and bounds literal search", () => {
    expect(propertiesQuerySchema.safeParse({
      status: "published",
      verification_status: "approved",
      search: "UNILAG hostel",
      limit: "50",
    }).success).toBe(true);
    expect(propertiesQuerySchema.safeParse({ status: "unknown" }).success).toBe(false);
    expect(propertiesQuerySchema.safeParse({ verification_status: "pending_review" }).success).toBe(false);
    expect(propertiesQuerySchema.safeParse({ search: "x".repeat(101) }).success).toBe(false);
    expect(propertiesQuerySchema.safeParse({ limit: "1000" }).success).toBe(false);
  });

  it("removes PostgREST filter grammar and wildcard characters from property search", () => {
    const sanitized = sanitizePropertySearch('Block A, "Villa"%_.*');
    expect(sanitized).toBe("Block A Villa");
    expect(sanitized).not.toMatch(/[(),.%_*"]/);
  });

  it("rejects invalid report statuses instead of silently broadening the query", () => {
    expect(reportsQuerySchema.parse({}).status).toBe("pending");
    expect(reportsQuerySchema.safeParse({ status: "all" }).success).toBe(true);
    expect(reportsQuerySchema.safeParse({ status: "internal" }).success).toBe(false);
  });

  it("bounds review queue pagination and validates status", () => {
    expect(reviewsQueueQuerySchema.parse({})).toEqual({ page: 1, per_page: 20 });
    expect(reviewsQueueQuerySchema.parse({ status: "all", page: "3", per_page: "50" })).toEqual({
      status: "all",
      page: 3,
      per_page: 50,
    });
    expect(reviewsQueueQuerySchema.safeParse({ page: "NaN" }).success).toBe(false);
    expect(reviewsQueueQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(reviewsQueueQuerySchema.safeParse({ per_page: "101" }).success).toBe(false);
    expect(reviewsQueueQuerySchema.safeParse({ status: "internal" }).success).toBe(false);
  });
});
