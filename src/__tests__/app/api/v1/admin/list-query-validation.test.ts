import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { querySchema as bookingsQuerySchema } from "@/app/api/v1/admin/bookings/route";
import {
  querySchema as propertiesQuerySchema,
  sanitizePropertySearch,
} from "@/app/api/v1/admin/properties/route";
import { querySchema as reportsQuerySchema } from "@/app/api/v1/admin/review-reports/route";
import { querySchema as reviewsQueueQuerySchema } from "@/app/api/v1/admin/reviews/queue/route";
import { configQuerySchema } from "@/app/api/v1/admin/config/route";
import { querySchema as faqsQuerySchema } from "@/app/api/public/faqs/route";
import { querySchema as agentCommissionsQuerySchema } from "@/app/api/v1/agent/commissions/route";
import { querySchema as agentPayoutsQuerySchema } from "@/app/api/v1/agent/payouts/route";
import { querySchema as landlordReviewsQuerySchema } from "@/app/api/v1/landlord/reviews/route";
import { querySchema as notificationsQuerySchema } from "@/app/api/v1/notifications/route";
import { querySchema as studentNotificationsQuerySchema } from "@/app/api/v1/student/notifications/route";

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

  it("validates the public FAQ category", () => {
    expect(faqsQuerySchema.safeParse({ category: "payments" }).success).toBe(true);
    expect(faqsQuerySchema.safeParse({ category: "private" }).success).toBe(false);
  });

  it("bounds Agent commission and payout list filters", () => {
    expect(agentCommissionsQuerySchema.parse({ limit: "50" }).limit).toBe(50);
    expect(agentCommissionsQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(agentPayoutsQuerySchema.safeParse({ status: "executed", limit: "25" }).success).toBe(true);
    expect(agentPayoutsQuerySchema.safeParse({ status: "pending_internal" }).success).toBe(false);
    expect(agentPayoutsQuerySchema.safeParse({ limit: "-1" }).success).toBe(false);
  });

  it("strictly validates platform configuration category filters", () => {
    expect(configQuerySchema.safeParse({ category: "financial" }).success).toBe(true);
    expect(configQuerySchema.safeParse({ category: "unknown" }).success).toBe(false);
    expect(configQuerySchema.safeParse({ extra: "ignored" }).success).toBe(false);
  });

  it("validates landlord review status filters", () => {
    expect(landlordReviewsQuerySchema.safeParse({ status: "published" }).success).toBe(true);
    expect(landlordReviewsQuerySchema.safeParse({ status: "draft" }).success).toBe(false);
  });

  it("bounds both role-independent and Student notification pagination", () => {
    expect(notificationsQuerySchema.parse({})).toEqual({ page: 1, per_page: 20, filter: "all" });
    expect(studentNotificationsQuerySchema.parse({ filter: "unread", page: "2", per_page: "50" })).toEqual({
      filter: "unread",
      page: 2,
      per_page: 50,
    });
    expect(studentNotificationsQuerySchema.parse({ limit: "25" }).per_page).toBe(25);
    expect(studentNotificationsQuerySchema.safeParse({ limit: "20", per_page: "10" }).success).toBe(false);
    expect(notificationsQuerySchema.safeParse({ page: "NaN" }).success).toBe(false);
    expect(studentNotificationsQuerySchema.safeParse({ per_page: "51" }).success).toBe(false);
    expect(notificationsQuerySchema.safeParse({ filter: "secret" }).success).toBe(false);
  });
});
