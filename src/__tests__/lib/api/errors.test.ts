/**
 * Unit tests: src/lib/api/errors.ts
 * ===========================================================================
 * Covers statusFor(code) — the mapping from stable API error codes to HTTP
 * statuses. This mapping is the contract every route relies on via fail().
 */
import { describe, it, expect } from "vitest";
import { API_ERROR_CODES, statusFor } from "@/lib/api/errors";

describe("statusFor — HTTP status mapping", () => {
  const cases: Array<[keyof typeof API_ERROR_CODES, number]> = [
    ["INVALID_REQUEST", 400],
    ["INVALID_UUID", 400],
    ["VALIDATION_FAILED", 400],
    ["UNAUTHENTICATED", 401],
    ["ACCOUNT_NOT_PROVISIONED", 401],
    ["UNAUTHORIZED", 403],
    ["ACCOUNT_SUSPENDED", 403],
    ["ACCOUNT_DEACTIVATED", 403],
    ["ACCOUNT_BANNED", 403],
    ["EMAIL_NOT_VERIFIED", 403],
    ["LANDLORD_VERIFICATION_REQUIRED", 403],
    ["MISSING_PERMISSION", 403],
    ["NO_ACTIVE_ASSIGNMENT", 403],
    ["NOT_FOUND", 404],
    ["CONFLICT", 409],
    ["DUPLICATE", 409],
    ["UNPROCESSABLE", 422],
    ["RATE_LIMITED", 429],
  ];

  for (const [codeKey, expectedStatus] of cases) {
    it(`maps ${codeKey} → ${expectedStatus}`, () => {
      expect(statusFor(API_ERROR_CODES[codeKey])).toBe(expectedStatus);
    });
  }

  it("returns 500 for an unknown code (defensive default)", () => {
    expect(statusFor("unknown_code" as never)).toBe(500);
  });
});

describe("API_ERROR_CODES — contract stability", () => {
  it("exports the full set of 20 stable codes", () => {
    const codes = Object.values(API_ERROR_CODES);
    expect(codes).toHaveLength(20);
  });

  it("exports exactly the expected set of codes (order-independent)", () => {
    expect(new Set(Object.values(API_ERROR_CODES))).toEqual(new Set([
      "invalid_request",
      "invalid_uuid",
      "validation_failed",
      "unauthenticated",
      "account_not_provisioned",
      "unauthorized",
      "account_suspended",
      "account_deactivated",
      "account_banned",
      "email_not_verified",
      "missing_permission",
      "no_active_assignment",
      "not_found",
      "conflict",
      "duplicate",
      "unprocessable",
      "rate_limited",
      "student_verification_required",
      "landlord_verification_required",
      "internal_error",
    ]));
  });

  it("every code is a lowercase snake_case string", () => {
    for (const code of Object.values(API_ERROR_CODES)) {
      expect(code).toMatch(/^[a-z][a-z0-9_]*$/);
    }
  });

  it("no duplicate code values (each key maps to a unique string)", () => {
    const codes = Object.values(API_ERROR_CODES);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
