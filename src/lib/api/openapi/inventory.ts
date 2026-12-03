/**
 * OpenAPI — route inventory (computed coverage denominator).
 * ===========================================================================
 * Counts the real Next.js App Router API route-handler files under
 * `src/app/api/**` so the `x-netlodge-coverage` extension reports an honest,
 * reproducibly-computed denominator instead of a hardcoded literal.
 *
 * WHAT IS COUNTED
 * ---------------
 * A "business API route" is a `route.ts` file under `src/app/api/**` that
 * implements one or more HTTP method exports (GET/POST/PUT/PATCH/DELETE) for a
 * real application endpoint. This is the denominator for coverage: it is the
 * set of routes that COULD eventually be documented.
 *
 * EXCLUSIONS (documented, not arbitrary)
 * --------------------------------------
 * Two route-handler files exist for infrastructure, not application business
 * logic, and are excluded from the denominator so the coverage fraction is not
 * distorted by routes that will never carry an OpenAPI contract:
 *
 *   1. `src/app/api/health/route.ts`
 *      A liveness probe. No session, no business logic, no client contract —
 *      it exists for orchestrators (Vercel/uptime checks). Documenting it in
 *      OpenAPI would mislead API consumers.
 *
 *   2. `src/app/api/internal/notification-worker/route.ts`
 *      An internal worker trigger invoked by the cron scheduler to drain the
 *      notification queue. It is not part of the public/application API
 *      surface; it is infrastructure plumbing. Documenting it would expose an
 *      internal implementation detail.
 *
 * If either exclusion path no longer exists, `countBusinessApiRoutes` still
 * succeeds (the exclusion is a no-op) — the count is purely "all route.ts
 * files minus the known exclusions that are present".
 *
 * DETERMINISM
 * -----------
 * The count is computed by walking the filesystem with sorted directory
 * iteration, so two runs over the same tree yield the same number. There is
 * no timestamp, no random ordering, and no environment dependency.
 *
 * FAIL-CLEAR
 * ----------
 * If the `src/app/api` directory cannot be read (e.g. the generator is run
 * from outside the repo root, or the directory was deleted), the function
 * THROWS — a silent `0` or `NaN` denominator would be worse than a loud
 * failure, because it would make coverage look 100% or undefined. The
 * generator and its tests treat a throw here as a hard build failure.
 */
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * Route-handler files excluded from the business-API denominator, with the
 * reason documented inline. Kept as a sorted list so the exclusion set is
 * auditable and the generated spec can enumerate it.
 */
export const BUSINESS_ROUTE_EXCLUSIONS: ReadonlyArray<{
  /** Repo-relative POSIX path of the excluded route.ts file. */
  path: string;
  /** Why this route is excluded from the coverage denominator. */
  reason: string;
}> = [
  {
    path: "src/app/api/health/route.ts",
    reason:
      "Liveness probe for orchestrators (no session, no business logic, " +
      "no client contract).",
  },
  {
    path: "src/app/api/internal/notification-worker/route.ts",
    reason:
      "Internal cron-triggered queue-drain worker; not part of the public " +
      "or application API surface.",
  },
];

/**
 * The repo root, resolved from this module's location
 * (`src/lib/api/openapi/inventory.ts` → four `..` segments to reach root).
 */
const REPO_ROOT = resolve(__dirname, "..", "..", "..", "..");

/**
 * Walk `src/app/api/**` and return every `route.ts` file as a repo-relative
 * POSIX path, sorted for determinism. Throws if the API directory is missing
 * or unreadable (fail-clear).
 */
function listRouteHandlerFiles(): string[] {
  const apiDir = join(REPO_ROOT, "src", "app", "api");
  if (!existsSync(apiDir)) {
    throw new Error(
      `route inventory: API directory not found at ${apiDir}. ` +
        `The generator must be run from the repo root.`,
    );
  }
  const out: string[] = [];
  const walk = (dir: string): void => {
    let entries: string[];
    try {
      // `withFileTypes: false` (the default) returns entry names as strings,
      // giving deterministic sorted traversal. The cast narrows the TS union
      // overload (string[] | Buffer[]) to the string[] case that always holds
      // at runtime for string-named directories.
      entries = readdirSync(dir, { withFileTypes: false }) as string[];
    } catch (e) {
      throw new Error(
        `route inventory: cannot read directory ${dir}: ${(e as Error).message}`,
      );
    }
    // Sort entries so traversal order is deterministic.
    for (const name of [...entries].sort()) {
      const full = join(dir, name);
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(full);
      } catch (e) {
        throw new Error(
          `route inventory: cannot stat ${full}: ${(e as Error).message}`,
        );
      }
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile() && name === "route.ts") {
        out.push(relative(REPO_ROOT, full).split("\\").join("/"));
      }
    }
  };
  walk(apiDir);
  return out.sort();
}

/**
 * The complete inventory: every `route.ts` under `src/app/api/**`, the
 * exclusion set (filtered to those that actually exist), and the resulting
 * business-API count. Computed afresh on each call so the generator never
 * serves a stale denominator.
 */
export interface RouteInventory {
  /** Every `route.ts` file found under `src/app/api/**` (sorted, repo-relative POSIX). */
  allHandlerRoutes: string[];
  /** The exclusion entries whose files actually exist on disk. */
  exclusionsApplied: typeof BUSINESS_ROUTE_EXCLUSIONS;
  /** `allHandlerRoutes` minus `exclusionsApplied` paths. */
  businessApiRoutes: string[];
  /** The coverage denominator: `businessApiRoutes.length`. */
  businessApiRouteCount: number;
}

/**
 * Compute the route inventory. Pure function of the filesystem state under
 * `src/app/api/**`. Throws on unreadable/missing directories (fail-clear).
 */
export function computeRouteInventory(): RouteInventory {
  const allHandlerRoutes = listRouteHandlerFiles();
  const exclusionPaths = new Set(BUSINESS_ROUTE_EXCLUSIONS.map((e) => e.path));
  const exclusionsApplied = BUSINESS_ROUTE_EXCLUSIONS.filter((e) =>
    existsSync(join(REPO_ROOT, ...e.path.split("/"))),
  );
  const businessApiRoutes = allHandlerRoutes.filter(
    (p) => !exclusionPaths.has(p),
  );
  return {
    allHandlerRoutes,
    exclusionsApplied,
    businessApiRoutes,
    businessApiRouteCount: businessApiRoutes.length,
  };
}
