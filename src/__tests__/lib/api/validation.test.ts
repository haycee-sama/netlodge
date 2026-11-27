/**
 * Unit tests: src/lib/api/validation.ts
 * ===========================================================================
 * Covers the kobo/naira money rule (integer kobo at the DB/API boundary),
 * Zod schema acceptance/rejection, and the nairaToKobo/koboToNaira converters.
 *
 * Business rule under test (API-0 §8): "Internal monetary calculations use kobo."
 */
import { describe, it, expect } from "vitest";
import {
  uuidSchema,
  uuidParam,
  paginationSchema,
  sortSchema,
  koboAmount,
  nairaAmount,
  nairaToKobo,
  koboToNaira,
  propertyTypeSchema,
  unitTypeSchema,
} from "@/lib/api/validation";

describe("kobo money rule", () => {
  it("accepts non-negative integer kobo amounts", () => {
    expect(koboAmount.safeParse(0).success).toBe(true);
    expect(koboAmount.safeParse(1).success).toBe(true);
    expect(koboAmount.safeParse(105500).success).toBe(true); // ₦1,055.00
    expect(koboAmount.safeParse(1_000_000_000).success).toBe(true);
  });

  it("rejects negative kobo amounts", () => {
    const r = koboAmount.safeParse(-1);
    expect(r.success).toBe(false);
  });

  it("rejects non-integer kobo amounts (no fractional kobo)", () => {
    const r = koboAmount.safeParse(100.5);
    expect(r.success).toBe(false);
  });

  it("rejects NaN kobo", () => {
    expect(koboAmount.safeParse(NaN).success).toBe(false);
  });
});

describe("nairaToKobo / koboToNaira converters", () => {
  it("converts whole naira to kobo by ×100", () => {
    expect(nairaToKobo(1000)).toBe(100_000);
    expect(nairaToKobo(1)).toBe(100);
    expect(nairaToKobo(0)).toBe(0);
  });

  it("rounds fractional naira to the nearest kobo (banker-safe round)", () => {
    // ₦10.555 → 1055.5 kobo → rounds to 1056 (Math.round rounds half up)
    expect(nairaToKobo(10.555)).toBe(1056);
    // ₦10.554 → 1055.4 kobo → rounds to 1055
    expect(nairaToKobo(10.554)).toBe(1055);
  });

  it("throws on non-finite naira (Infinity / NaN)", () => {
    expect(() => nairaToKobo(Infinity)).toThrow();
    expect(() => nairaToKobo(-Infinity)).toThrow();
    expect(() => nairaToKobo(NaN)).toThrow();
  });

  it("koboToNaira divides by 100", () => {
    expect(koboToNaira(100_000)).toBe(1000);
    expect(koboToNaira(105)).toBe(1.05);
    expect(koboToNaira(0)).toBe(0);
  });

  it("round-trips whole-naira amounts losslessly", () => {
    const naira = 2500;
    expect(koboToNaira(nairaToKobo(naira))).toBe(naira);
  });
});

describe("nairaAmount schema (display layer)", () => {
  it("accepts non-negative naira up to 1 billion", () => {
    expect(nairaAmount.safeParse(0).success).toBe(true);
    expect(nairaAmount.safeParse(2500).success).toBe(true);
    expect(nairaAmount.safeParse(1_000_000_000).success).toBe(true);
  });

  it("rejects naira above the 1 billion cap", () => {
    expect(nairaAmount.safeParse(1_000_000_001).success).toBe(false);
  });

  it("rejects negative naira", () => {
    expect(nairaAmount.safeParse(-1).success).toBe(false);
  });

  // Note: nairaAmount deliberately allows fractions (display concern); the
  // kobo rule is enforced at the koboAmount boundary, not nairaAmount.
});

describe("uuidSchema / uuidParam", () => {
  it("accepts valid UUIDs", () => {
    expect(uuidSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success).toBe(true);
  });

  it("rejects non-UUID strings", () => {
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(uuidSchema.safeParse("123").success).toBe(false);
    expect(uuidSchema.safeParse("").success).toBe(false);
  });

  it("uuidParam parses an { id } object", () => {
    const r = uuidParam.safeParse({ id: "550e8400-e29b-41d4-a716-446655440000" });
    expect(r.success).toBe(true);
  });

  it("uuidParam rejects a missing id", () => {
    expect(uuidParam.safeParse({}).success).toBe(false);
  });
});

describe("paginationSchema", () => {
  it("applies defaults (page=1, perPage=20) when empty", () => {
    const r = paginationSchema.safeParse({});
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.page).toBe(1);
      expect(r.data.perPage).toBe(20);
    }
  });

  it("coerces string numbers from query params", () => {
    const r = paginationSchema.safeParse({ page: "3", perPage: "50" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.page).toBe(3);
      expect(r.data.perPage).toBe(50);
    }
  });

  it("rejects page < 1", () => {
    expect(paginationSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(paginationSchema.safeParse({ page: -1 }).success).toBe(false);
  });

  it("rejects perPage > 100 (max cap)", () => {
    expect(paginationSchema.safeParse({ perPage: 101 }).success).toBe(false);
    expect(paginationSchema.safeParse({ perPage: 100 }).success).toBe(true);
  });

  it("rejects perPage < 1", () => {
    expect(paginationSchema.safeParse({ perPage: 0 }).success).toBe(false);
  });

  it("rejects non-integer perPage", () => {
    expect(paginationSchema.safeParse({ perPage: 1.5 }).success).toBe(false);
  });
});

describe("sortSchema", () => {
  it("accepts asc / desc", () => {
    expect(sortSchema.parse("asc")).toBe("asc");
    expect(sortSchema.parse("desc")).toBe("desc");
  });

  it("defaults to asc for invalid values (catch fallback)", () => {
    expect(sortSchema.parse("invalid" as unknown as "asc")).toBe("asc");
    expect(sortSchema.parse(undefined as unknown as "asc")).toBe("asc");
  });
});

describe("propertyTypeSchema / unitTypeSchema enums", () => {
  it("accepts the canonical property types", () => {
    const valid = ["hostel_block", "apartment_building", "terrace_house", "detached_house", "self_contain_block", "shared_house"];
    for (const t of valid) {
      expect(propertyTypeSchema.safeParse(t).success, `expected ${t} to be valid`).toBe(true);
    }
  });

  it("rejects unknown property types", () => {
    expect(propertyTypeSchema.safeParse("mansion").success).toBe(false);
    expect(propertyTypeSchema.safeParse("").success).toBe(false);
  });

  it("accepts the canonical unit types", () => {
    const valid = ["single_room", "self_contain", "shared_room", "bed_space", "apartment", "studio"];
    for (const t of valid) {
      expect(unitTypeSchema.safeParse(t).success, `expected ${t} to be valid`).toBe(true);
    }
  });

  it("rejects unknown unit types", () => {
    expect(unitTypeSchema.safeParse("penthouse").success).toBe(false);
  });
});
