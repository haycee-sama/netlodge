/**
 * API-1C Batch 2 — service-role allowlist enforcement test.
 * ===========================================================================
 * Fails if `serviceClient` is imported outside the documented allowlist.
 *
 * The service-role Supabase client bypasses RLS. To keep the privileged
 * surface auditable, every import MUST fall into one of:
 *
 *   1. System processes — `src/app/api/cron/*`, `src/app/api/internal/*`,
 *      `src/app/api/webhooks/*` (trusted callers: cron-secret, signed
 *      webhook, internal worker).
 *   2. Admin cross-tenant operations — `src/app/api/v1/admin/*` (gated by
 *      `requirePermission` before the service-role call).
 *   3. The explicit non-admin allowlist below — routes where service-role is
 *      genuinely required for a documented reason (cross-tenant profile read,
 *      service_role-only RPC, private-bucket signed URLs, admin-only-delete
 *      RLS, or a config table with no anon-read RLS policy).
 *
 * Adding a new `serviceClient` import requires either (a) placing the route
 * under one of the allowlist directories, or (b) appending the file to
 * EXPLICIT_NON_ADMIN_ALLOWLIST with a one-line justification comment in the
 * route source (`// API-1C Batch 2: service-role required: <reason>`).
 *
 * This test is the CI guard described in API_1C_SECURITY_RISK_ASSESSMENT.md
 * §4.3.3 (enforcement via lint/grep). It runs as part of `bun run test:unit`.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const API_ROOT = "src/app/api";

/** Directory prefixes that are allowlisted wholesale (system + admin). */
const ALLOWLIST_PREFIXES = [
  "src/app/api/cron/",
  "src/app/api/internal/",
  "src/app/api/webhooks/",
  "src/app/api/v1/admin/",
];

/**
 * Explicit non-admin routes where service-role is genuinely required.
 * Each entry MUST have a matching `// API-1C Batch 2: service-role required`
 * comment in the route source documenting the reason.
 */
const EXPLICIT_NON_ADMIN_ALLOWLIST = [
  // public/pricing — reads platform config via get_active_config_value RPC;
  //   no anon-read RLS policy exists on the config tables (migration 0059
  //   grants execute to authenticated only). Dropping service-role requires
  //   a DB migration (deferred).
  "src/app/api/public/pricing/route.ts",
  // landlord/agents (GET) — cross-tenant join to the agent's `profiles` row;
  //   profiles_select_self_or_admin RLS would block the agent's columns.
  "src/app/api/v1/landlord/agents/route.ts",
  // landlord/agents/search — cross-tenant lookup of agent profiles/user_roles
  //   by email (explicit feature purpose; RLS is self-scoped by design).
  "src/app/api/v1/landlord/agents/search/route.ts",
  // landlord/.../images/register — log_audit_event("property.updated") is a
  //   privileged event type the RPC rejects from authenticated callers.
  "src/app/api/v1/landlord/properties/[propertyId]/images/register/route.ts",
  // landlord/.../units/[unitId]/images/register — same privileged audit event.
  "src/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/images/register/route.ts",
  // landlord/.../occupants — cross-tenant read of occupant `profiles` PII
  //   (legitimate for a managing landlord); unitId is now bound to propertyId.
  "src/app/api/v1/landlord/properties/[propertyId]/units/[unitId]/occupants/route.ts",
  // student/bookings/[id]/payment — record_payment_failure RPC is
  //   service_role-only (revoked from authenticated); payment_attempts has no
  //   authenticated UPDATE policy.
  "src/app/api/v1/student/bookings/[id]/payment/route.ts",
  // student/account/deletion-request — table + RPCs are not in database.types
  //   (schema gap, not a service-role issue); deferred pending a migration.
  "src/app/api/v1/student/account/deletion-request/route.ts",
  // student/avatar — multipart upload to the avatars Storage bucket; kept on
  //   service-role to avoid cookie/JWT refresh-timing regressions that cannot
  //   be exercised in unit tests. (Bucket RLS would otherwise permit the swap.)
  "src/app/api/v1/student/avatar/route.ts",
  // verification/cases — log_audit_event("verification.case_created") requires
  //   service_role (non-user-level event).
  "src/app/api/v1/verification/cases/route.ts",
  // verification/cases/[id]/documents — createSignedUploadUrl + list on the
  //   private verification-evidence bucket; caseId bound via ownership check.
  "src/app/api/v1/verification/cases/[id]/documents/route.ts",
  // verification/cases/[id]/documents/[documentId] — verification_documents
  //   delete RLS is admin-only; storage delete is service_role-only.
  "src/app/api/v1/verification/cases/[id]/documents/[documentId]/route.ts",
  // support/operations/metrics — cross-tenant aggregate; manage_all is not in
  //   any RLS policy (RLS only knows support.tickets.read).
  "src/app/api/v1/support/operations/metrics/route.ts",
  // support/operations/workload — same cross-tenant aggregate rationale.
  "src/app/api/v1/support/operations/workload/route.ts",
];

/** Recursively collect route files under API_ROOT. */
function collectRouteFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectRouteFiles(full, acc);
    } else if (entry.endsWith(".ts")) {
      acc.push(full);
    }
  }
  return acc;
}

/** A file imports serviceClient if it has an import-from line for it. */
function importsServiceClient(file: string): boolean {
  const src = readFileSync(file, "utf8");
  // Match `import ... from "@/lib/api/service-client"` (static import) OR a
  // dynamic `import("@/lib/api/service-client")`. A bare comment mention does
  // NOT count.
  return /from\s+["']@\/lib\/api\/service-client["']/.test(src)
    || /import\s*\(\s*["']@\/lib\/api\/service-client["']\s*\)/.test(src);
}

function isAllowlisted(file: string): boolean {
  if (ALLOWLIST_PREFIXES.some((p) => file.startsWith(p))) return true;
  return EXPLICIT_NON_ADMIN_ALLOWLIST.includes(file);
}

describe("API-1C Batch 2: serviceClient allowlist enforcement", () => {
  const allRoutes = collectRouteFiles(API_ROOT).sort();
  const importers = allRoutes.filter(importsServiceClient);
  const violators = importers.filter((f) => !isAllowlisted(f));

  it("every serviceClient importer is in the allowlist", () => {
    expect(violators, [
      "serviceClient imported outside the allowlist in:",
      ...violators.map((f) => `  - ${f}`),
      "Either move the route under cron/internal/webhooks/v1/admin,",
      "or add it to EXPLICIT_NON_ADMIN_ALLOWLIST in this test with a",
      "`// API-1C Batch 2: service-role required: <reason>` comment in the route.",
    ].join("\n")).toEqual([]);
  });

  it("every explicit non-admin allowlist entry actually imports serviceClient", () => {
    // Catches stale allowlist entries (a route that was swapped to the typed
    // client but not removed from the allowlist).
    const stale = EXPLICIT_NON_ADMIN_ALLOWLIST.filter(
      (f) => !importers.includes(f),
    );
    expect(stale, [
      "EXPLICIT_NON_ADMIN_ALLOWLIST entries that no longer import serviceClient",
      "(remove them from the allowlist):",
      ...stale.map((f) => `  - ${f}`),
    ].join("\n")).toEqual([]);
  });

  it("importer count is within the expected range (regression guard)", () => {
    // Post-Batch-2: 40 importers (11 system + 14 admin + 15 explicit non-admin).
    // If this number grows, a new service-role use was added — review it.
    expect(importers.length).toBeLessThanOrEqual(42);
    expect(importers.length).toBeGreaterThanOrEqual(38);
  });
});
