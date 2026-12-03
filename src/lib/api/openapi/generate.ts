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
    "This spec is generated from Zod schemas. Routes registered in this " +
    "release are documented; not all 191 routes are covered yet (see " +
    "`x-netlodge-coverage`).",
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
  // The directive forbids inflating coverage figures, so the spec itself
  // declares how many of the 191 routes it documents.
  const enriched: OpenAPIObject = {
    ...doc,
    "x-netlodge-coverage": {
      registeredOperations: stats.operationCount,
      totalHandlerRoutes: 191,
      sourceFiles: stats.sourceFiles,
      operationsBySource: stats.operationsBySource,
      note:
        "Partial coverage. This release documents a representative slice; " +
        "remaining routes are added incrementally via the registry pattern.",
    },
  };

  return enriched;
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
