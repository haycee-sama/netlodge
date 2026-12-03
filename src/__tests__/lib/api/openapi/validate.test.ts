/**
 * OpenAPI 3.1 formal validation — positive + negative tests (Batch API-4-1).
 * ===========================================================================
 * Exercises `validateOpenApiDocument` / `assertValidOpenApiDocument` against:
 *   - POSITIVE: the generated NetLodge spec (must be valid) + a minimal
 *     known-good OAS 3.1 document.
 *   - NEGATIVE: intentionally-broken OpenAPI documents that must FAIL formal
 *     validation for the right reasons (missing required field, invalid HTTP
 *     operation structure, invalid schema construct).
 *
 * These tests prove the validator actually catches specification violations —
 * they are the in-suite equivalent of the compatibility probe run before
 * `@hyperjump/json-schema` was committed. They guard against both a broken
 * validator upgrade AND a regression in the generated spec.
 *
 * Note on `$ref` resolution: the official OpenAPI 3.1 meta-schema treats
 * `$ref` as a URI-reference string; target resolution is a separate semantic
 * step (NOT a meta-schema structural check). Dangling-`$ref` detection lives
 * in the generator test suite (`generator.test.ts: "has NO dangling $refs"`),
 * which is the complementary check. This file covers formal meta-schema
 * validation only.
 */
import { describe, it, expect } from "vitest";
import {
  validateOpenApiDocument,
  assertValidOpenApiDocument,
} from "@/lib/api/openapi/validate";
import {
  registerOpenApiSlice,
  generateDocument,
} from "@/lib/api/openapi";
import type { OpenAPIObject } from "openapi3-ts/oas31";

// Register the slice once for the suite (the registry is a singleton).
let _registered = false;
function ensureRegistered() {
  if (_registered) return;
  registerOpenApiSlice();
  _registered = true;
}

function specDoc(): OpenAPIObject {
  ensureRegistered();
  return generateDocument();
}

/** A minimal, spec-text-valid OpenAPI 3.1 document. */
const minimalGood: OpenAPIObject = {
  openapi: "3.1.0",
  info: { title: "Minimal", version: "1.0.0", license: { name: "MIT" } },
  servers: [{ url: "/api" }],
  paths: {
    "/items": {
      get: {
        parameters: [{ name: "q", in: "query", schema: { type: "string" } }],
        responses: {
          "200": {
            description: "ok",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { id: { type: "string" } },
                  required: ["id"],
                },
              },
            },
          },
        },
      },
    },
  },
} as unknown as OpenAPIObject;

describe("OpenAPI 3.1 formal validation — POSITIVE", () => {
  it("the generated NetLodge spec is valid against the official OAS 3.1 meta-schema", async () => {
    const result = await validateOpenApiDocument(specDoc());
    expect(result.valid, JSON.stringify(result.findings.slice(0, 5))).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("assertValidOpenApiDocument does NOT throw for the generated spec", async () => {
    await expect(assertValidOpenApiDocument(specDoc())).resolves.toBeDefined();
  });

  it("a minimal known-good OAS 3.1 document is valid", async () => {
    const result = await validateOpenApiDocument(minimalGood);
    expect(result.valid, JSON.stringify(result.findings.slice(0, 5))).toBe(true);
  });
});

describe("OpenAPI 3.1 formal validation — NEGATIVE", () => {
  it("FAILS: document missing the required `info` field", async () => {
    const bad = { openapi: "3.1.0", paths: {} } as unknown as OpenAPIObject;
    const result = await validateOpenApiDocument(bad);
    expect(result.valid).toBe(false);
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("FAILS: invalid HTTP operation structure (`responses` is a string)", async () => {
    const bad = {
      openapi: "3.1.0",
      info: { title: "T", version: "1.0.0" },
      paths: { "/x": { get: { responses: "not-an-object" } } },
    } as unknown as OpenAPIObject;
    const result = await validateOpenApiDocument(bad);
    expect(result.valid).toBe(false);
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("FAILS: invalid schema construct (`type` is a number, must be a string)", async () => {
    const bad = {
      openapi: "3.1.0",
      info: { title: "T", version: "1.0.0" },
      paths: {
        "/x": {
          get: {
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": { schema: { type: 123 } },
                },
              },
            },
          },
        },
      },
    } as unknown as OpenAPIObject;
    const result = await validateOpenApiDocument(bad);
    expect(result.valid).toBe(false);
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("FAILS: `openapi` version is not a valid 3.1 version string", async () => {
    const bad = {
      openapi: "2.0", // Swagger 2.0, not OpenAPI 3.1
      info: { title: "T", version: "1.0.0" },
      paths: {},
    } as unknown as OpenAPIObject;
    const result = await validateOpenApiDocument(bad);
    expect(result.valid).toBe(false);
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("assertValidOpenApiDocument THROWS with an actionable summary for an invalid doc", async () => {
    const bad = { openapi: "3.1.0", paths: {} } as unknown as OpenAPIObject;
    await expect(assertValidOpenApiDocument(bad)).rejects.toThrow(
      /OpenAPI 3\.1 document FAILED formal validation/,
    );
  });

  it("findings are sanitised — they carry no instance values (no secret/body leak)", async () => {
    // Embed a fake "secret" in the document; it must NOT appear in findings.
    const bad = {
      openapi: "3.1.0",
      info: { title: "T", version: "1.0.0" },
      paths: {
        "/x": {
          get: {
            // `responses` is a string → triggers a finding; the fake secret
            // value below must never surface in the findings list.
            responses: "sk_test_FAKESECRET_0123456789abcdef",
          },
        },
      },
    } as unknown as OpenAPIObject;
    const result = await validateOpenApiDocument(bad);
    expect(result.valid).toBe(false);
    const findingsJson = JSON.stringify(result.findings);
    expect(findingsJson).not.toContain("sk_test_FAKESECRET");
    expect(findingsJson).not.toContain("FAKESECRET");
  });
});
