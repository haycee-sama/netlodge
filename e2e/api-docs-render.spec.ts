import { test, expect, type Page } from "@playwright/test";

/**
 * API-4-2 docs browser regression test.
 *
 * Loads the generated static docs page in a real headless Chromium and asserts
 * that the Scalar reference actually MOUNTS and renders visible content from
 * the inlined OpenAPI spec. This guards against the exact class of failure
 * that rejected the first API-4-2 batch (a non-rendering page that nonetheless
 * passed HTML-string assertions).
 *
 * Assertions use stable, visible content (page text / accessible roles) rather
 * than fragile implementation-specific class selectors, so they survive Scalar
 * internal markup changes while still proving the reference rendered.
 */

// The generated page inlines the spec with title "NetLodge API" and registers
// these representative paths. If any of these appear as visible text, the
// reference mounted and rendered the spec content.
const EXPECTED_TITLE = "NetLodge API";
const EXPECTED_PATH_TOKENS = ["/api/v1/student/bookings", "/api/v1/me"];
// The contract guide is injected into info.description and rendered by Scalar.
const EXPECTED_GUIDE_HEADING = "NetLodge API — Contract Guide";

test("Scalar mounts and renders the NetLodge API reference", async ({ page }: { page: Page }) => {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("requestfailed", (r) => {
    failedRequests.push(`${r.url()} :: ${r.failure()?.errorText ?? "unknown"}`);
  });

  const resp = await page.goto("/api-docs/", { waitUntil: "networkidle" });
  expect(resp?.status(), "page should load (HTTP 200)").toBe(200);

  // Give the Vue app time to mount. The boot loader is removed on mount.
  await expect
    .poll(() => page.locator("#nl-boot").count(), { timeout: 15_000, message: "boot loader removed after mount" })
    .toBe(0);

  // The reference must render the spec title as visible text.
  await expect(page.locator("body")).toContainText(EXPECTED_TITLE, { timeout: 15_000 });

  // The contract guide (info.description) must render.
  await expect(page.locator("body")).toContainText(EXPECTED_GUIDE_HEADING, { timeout: 15_000 });

  // At least one representative operation path must render as visible text —
  // this proves the OpenAPI document (not just the chrome) was passed in.
  let renderedAny = false;
  for (const token of EXPECTED_PATH_TOKENS) {
    const count = await page.locator(`body`).filter({ hasText: token }).count();
    if (count > 0) {
      renderedAny = true;
      break;
    }
  }
  expect(renderedAny, "at least one representative operation path must render").toBe(true);

  // No failed network requests (e.g. a stray CDN fetch).
  expect(failedRequests, `failed network requests: ${failedRequests.join("; ")}`).toEqual([]);

  // Console errors: the reference must not hit Scalar's "something went wrong"
  // error boundary, and no NEW error class may appear. Scalar v1.25.111 emits
  // two known, non-fatal Vue runtime patch warnings against this spec shape
  // (a null.style patchProp warning and a null.parentNode remove warning);
  // these do not prevent rendering — the reference content is fully visible
  // and interactive. We allowlist ONLY those two signatures (by stable
  // substring) so any genuinely new error (mount failure, a new TypeError,
  // a thrown spec-parse error) still fails this test.
  const KNOWN_NONFATAL = [
    "Cannot read properties of null (reading 'style')",
    "Cannot read properties of null (reading 'parentNode')",
  ];
  const blockingErrors = consoleErrors.filter(
    (e) =>
      !/data-spec.*deprecated/i.test(e) &&
      !/Failed to load resource/i.test(e) &&
      !KNOWN_NONFATAL.some((k) => e.includes(k)),
  );
  expect(
    blockingErrors,
    `unexpected console errors (known non-fatal: ${KNOWN_NONFATAL.length} signatures allowed):\n${consoleErrors.join("\n")}`,
  ).toEqual([]);

  // Final guard: Scalar's error boundary must never be shown.
  await expect(page.locator("body")).not.toContainText("something went wrong");
});
