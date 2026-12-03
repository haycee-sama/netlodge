/**
 * Tiny static-file server for the API-4-2 docs browser test.
 *
 * Serves public/api-docs/ over HTTP on the port given by PORT (default 4319) so
 * the Playwright render spec can load /api-docs/index.html in a real browser.
 * No deps — only node:http + node:fs. Intentionally minimal: it exists solely
 * to host the generated static docs for the render regression test.
 *
 * Usage: node e2e/_static_server.mjs  (spawned by playwright.config.ts webServer)
 */
import { createServer } from "node:http";
import { readFile } from "node:fs";
import { extname, resolve, normalize, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const ROOT = resolve(here, "..", "public", "api-docs");
const PORT = Number(process.env.PORT) || 4319;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = createServer((req, res) => {
  let url = (req.url || "/").split("?")[0];
  // The docs site is served at /api-docs/; ROOT already points at public/api-docs,
  // so strip that prefix to avoid double-nesting the path.
  if (url === "/api-docs" || url === "/api-docs/") url = "/index.html";
  else if (url.startsWith("/api-docs/")) url = url.slice("/api-docs".length);
  const rel = normalize(url).replace(/^\/+/, "");
  const filePath = join(ROOT, rel);
  readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found: " + url);
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, () => {
  // Playwright webServer waits for this line on stdout.
  console.log(`api-docs static server listening on http://127.0.0.1:${PORT}/api-docs/`);
});
