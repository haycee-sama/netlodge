import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/client";
import { fetchProperties } from "./property-service";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

type Row = Record<string, any>;

class MemoryQuery {
  private filters: Array<(row: Row) => boolean> = [];
  private orders: Array<{ column: string; ascending: boolean }> = [];
  private offset = 0;
  private limit = Number.POSITIVE_INFINITY;
  private exactCount = false;

  constructor(private readonly rows: Row[]) {}

  select(_columns?: string, options?: { count?: string }) {
    this.exactCount = options?.count === "exact";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  in(column: string, values: unknown[]) {
    const allowed = new Set(values);
    this.filters.push((row) => allowed.has(row[column]));
    return this;
  }
  gte(column: string, value: number) {
    this.filters.push((row) => Number(row[column]) >= value);
    return this;
  }
  lte(column: string, value: number) {
    this.filters.push((row) => Number(row[column]) <= value);
    return this;
  }
  or(_expression: string) {
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orders.push({ column, ascending: options?.ascending !== false });
    return this;
  }
  range(from: number, to: number) {
    this.offset = from;
    this.limit = to - from + 1;
    return this;
  }
  private execute() {
    let rows = this.rows.filter((row) => this.filters.every((filter) => filter(row)));
    const count = rows.length;
    for (const order of [...this.orders].reverse()) {
      rows = rows.sort((a, b) => {
        const left = a[order.column];
        const right = b[order.column];
        const result = left === right ? 0 : left < right ? -1 : 1;
        return order.ascending ? result : -result;
      });
    }
    rows = rows.slice(this.offset, this.offset + this.limit);
    return { data: rows, error: null, count: this.exactCount ? count : null };
  }
  then<TResult1 = { data: Row[]; error: null; count: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: Row[]; error: null; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

function installDatabase(properties: Row[], units: Row[], facilities: Row[]) {
  const tables: Record<string, Row[]> = {
    properties,
    units,
    property_facilities: facilities,
    floors: [],
  };
  vi.mocked(createClient).mockReturnValue({
    from: (table: string) => new MemoryQuery(tables[table] ?? []),
  } as any);
}

function makeProperty(index: number): Row {
  return {
    id: `property-${index}`,
    slug: `property-${index}`,
    name: `Property ${index}`,
    description: "",
    property_type: "hostel",
    status: "published",
    verification_status: "approved",
    created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    updated_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    property_facilities: [],
  };
}

describe("fetchProperties pagination and filters", () => {
  beforeEach(() => vi.clearAllMocks());

  it("applies every facility filter before pagination and reports the exact total", async () => {
    const properties = Array.from({ length: 125 }, (_, index) => makeProperty(index + 1));
    const units = properties.map((property) => ({
      property_id: property.id,
      status: "available",
      rent_kobo: 100_000,
      deleted_at: null,
    }));
    const facilities = properties.flatMap((property, index) => [
      { property_id: property.id, facility: "wifi" },
      ...(index < 110 ? [{ property_id: property.id, facility: "water" }] : []),
    ]);
    installDatabase(properties, units, facilities);

    const result = await fetchProperties({
      facilities: ["wifi", "water"],
      page: 2,
      pageSize: 10,
    });

    expect(result.error).toBeNull();
    expect(result.data?.total).toBe(110);
    expect(result.data?.items).toHaveLength(10);
    expect(result.data?.items.every((property) => property.id.startsWith("property-"))).toBe(true);
  });

  it("price-sorts all matching properties rather than truncating the candidate set at 100", async () => {
    const properties = Array.from({ length: 125 }, (_, index) => makeProperty(index + 1));
    const units = properties.map((property, index) => ({
      property_id: property.id,
      status: "available",
      rent_kobo: (index + 1) * 1_000,
      deleted_at: null,
    }));
    installDatabase(properties, units, []);

    const result = await fetchProperties({
      sortBy: "price_asc",
      page: 5,
      pageSize: 25,
    });

    expect(result.error).toBeNull();
    expect(result.data?.total).toBe(125);
    expect(result.data?.items).toHaveLength(25);
    expect(result.data?.items[0].price_from_kobo).toBe(101_000);
    expect(result.data?.items[24].price_from_kobo).toBe(125_000);
  });
});
