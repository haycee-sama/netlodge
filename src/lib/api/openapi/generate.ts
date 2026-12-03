/**
 * OpenAPI — document generator.
 * ===========================================================================
 * Builds the OpenAPI 3.1 document from the route registrations collected by
 * `registry.ts`. The document is assembled via `OpenApiGeneratorV31` from
 * `@asteasolutions/zod-to-openapi`; this module supplies the fixed `info`,
 * `servers`, and global metadata, then merges the generated `components` and
 * `paths`.
 *
 * Determinism: the generator output is stable for a fixed set of
 * registrations — calling `generateDocument()` twice with no registration
 * changes yields byte-identical JSON (after stable key ordering). The
 * reproducibility test in `generator.test.ts` asserts this by serializing
 * twice and comparing.
 */
import "./extend";
import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import type { OpenAPIObject } from "openapi3-ts/oas31";
import { getRegistry, getRegistrationStats } from "./registry";
import { computeRouteInventory, type RouteInventory } from "./inventory";

/** Fixed spec metadata. The version is the OpenAPI revision, NOT the app version. */
const SPEC_INFO = {
  title: "NetLodge API",
  version: "1.0.0",
  description:
    "NetLodge REST API. All responses use the canonical envelope " +
    "`{ data }` (success) or `{ error: { code, message, correlationId?, details? } }` " +
    "(failure). Financial values are in kobo (integer). The server is the " +
    "authoritative security boundary — RLS + PBAC (`has_permission`) + " +
    "resource-scoped ownership checks are enforced server-side; " +
    "client-supplied identity is never trusted.\n\n" +
    "This spec is generated from Zod schemas. A representative slice of " +
    "routes is documented in this release; not all business API routes are " +
    "covered yet (see `x-netlodge-coverage`).",
  contact: { name: "NetLodge Platform" },
  license: { name: "Proprietary" },
} as const;

/**
 * Build the OpenAPI 3.1 document from the current registry state.
 *
 * `generateDocument` is called once per generation run; it consumes the
 * registry's accumulated definitions (components + paths). The returned
 * object is a plain JSON-serializable document.
 */
export function generateDocument(): OpenAPIObject {
  const generator = new OpenApiGeneratorV31(getRegistry().definitions);
  const stats = getRegistrationStats();

  const doc = generator.generateDocument({
    openapi: "3.1.0",
    info: SPEC_INFO,
    servers: [
      { url: "/api", description: "Same-origin (Next.js App Router under /api)" },
    ],
    // No global `security` — each operation declares its own requirement
    // (session cookie / webhook HMAC / cron bearer), because the three
    // authentication patterns are mutually exclusive per route.
    tags: buildTags(),
  });

  // Attach vendor extensions documenting the partial coverage honestly.
  // The denominator is COMPUTED from the route-handler inventory at generation
  // time (see `inventory.ts`), never hardcoded, so it stays accurate as routes
  // are added or removed. The fields are unit-consistent: all counts are of
  // HTTP operations, and the denominator is a count of business API routes
  // (route-handler files excluding the documented infrastructure paths).
  const inventory = computeRouteInventory();
  const enriched: OpenAPIObject & {
    "x-netlodge-coverage": CoverageExtension;
  } = {
    ...doc,
    "x-netlodge-coverage": buildCoverageExtension(stats, inventory),
  };

  return enriched;
}

/**
 * The shape of the `x-netlodge-coverage` vendor extension. All fields are
 * computed at generation time; none are hardcoded literals.
 */
interface CoverageExtension {
  /** HTTP operations documented in this spec (method × path). */
  registeredOperations: number;
  /** Distinct OpenAPI paths documented in this spec. */
  registeredPaths: number;
  /** Distinct source files (route handlers) documented in this spec. */
  registeredSourceFiles: number;
  /**
   * The coverage denominator: every `route.ts` under `src/app/api/**` that
   * implements a real application endpoint. Two infrastructure route-handler
   * files are excluded (see `exclusions`).
   */
  businessApiRouteCount: number;
  /** Every `route.ts` under `src/app/api/**` (before exclusions). */
  totalHandlerRoutes: number;
  /** Route-handler files excluded from the denominator, with reasons. */
  exclusions: { path: string; reason: string }[];
  /** Per-source-file mapping of the operations this spec documents. */
  sourceFiles: string[];
  operationsBySource: Record<string, string[]>;
  note: string;
}

/** Build the coverage extension from registry stats + the route inventory. */
function buildCoverageExtension(
  stats: ReturnType<typeof getRegistrationStats>,
  inventory: RouteInventory,
): CoverageExtension {
  // Distinct OpenAPI paths = unique paths across every source file's
  // registered operations (each "METHOD path" string's path component).
  const distinctPaths = new Set<string>();
  for (const ops of Object.values(stats.operationsBySource)) {
    for (const op of ops) {
      // op shape: "GET /api/v1/..." — take everything after the method.
      const space = op.indexOf(" ");
      if (space > 0) distinctPaths.add(op.slice(space + 1));
    }
  }
  return {
    registeredOperations: stats.operationCount,
    registeredPaths: distinctPaths.size,
    registeredSourceFiles: stats.sourceFiles.length,
    businessApiRouteCount: inventory.businessApiRouteCount,
    totalHandlerRoutes: inventory.allHandlerRoutes.length,
    exclusions: inventory.exclusionsApplied.map((e) => ({
      path: e.path,
      reason: e.reason,
    })),
    sourceFiles: stats.sourceFiles,
    operationsBySource: stats.operationsBySource,
    note:
      "Partial coverage. `businessApiRouteCount` is the denominator: every " +
      "`route.ts` under `src/app/api/**` minus the documented `exclusions` " +
      "(infrastructure routes that carry no client contract). " +
      "`registeredOperations` is the numerator (HTTP method × path pairs " +
      "documented in this spec). Computed at generation time — never " +
      "hardcoded. Remaining routes are added incrementally via the registry " +
      "pattern.",
  };
}

/** Stable tag list derived from the known domain segments. */
function buildTags(): { name: string; description: string }[] {
  return [
    { name: "me", description: "Authenticated identity / self profile." },
    { name: "student", description: "Student-facing booking, payment, and review routes." },
    { name: "landlord", description: "Landlord property, agent, and finance routes." },
    { name: "agent", description: "Agent assignment, booking, and commission routes." },
    { name: "admin", description: "Admin operations: users, finance, verification." },
    { name: "webhooks", description: "Inbound provider webhooks (Paystack). No session; HMAC-verified." },
    { name: "cron", description: "Scheduled-job routes. No session; CRON_SECRET bearer." },
  ];
}
