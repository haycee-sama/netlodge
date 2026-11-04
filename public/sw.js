/**
 * NetLodge Service Worker
 *
 * Strategy:
 *   - Static assets (JS, CSS, images, fonts): cache-first
 *   - Pages: network-first, fallback to cache
 *   - API GET requests: network-first, fallback to cache (stale-while-revalidate)
 *   - API mutations (POST/PUT/DELETE): network-only (never cache)
 *
 * Offline capability:
 *   - Saved properties are cached for offline viewing
 *   - Static pages (homepage, terms, privacy) are precached
 *   - Booking flow requires network (payment can't be offline)
 */

const CACHE_VERSION = "netlodge-v1";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;
const API_CACHE = `${CACHE_VERSION}-api`;

// Assets to precache on install
const PRECACHE_URLS = [
  "/",
  "/properties",
  "/universities",
  "/terms",
  "/privacy",
  "/cookies",
  "/how-it-works",
  "/safety",
  "/help",
  "/manifest.json",
  "/favicon.svg",
];

// Routes that require network (never cache)
const NETWORK_ONLY_PATTERNS = [
  /\/api\/payments\//,
  /\/api\/paystack\//,
  /\/api\/admin\//,
  /\/api\/account\//,
  /\/api\/booking-modifications\//,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith("netlodge-") && name !== CACHE_VERSION + "-static" && name !== CACHE_VERSION + "-pages" && name !== CACHE_VERSION + "-api")
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests (mutations are network-only)
  if (request.method !== "GET") {
    return;
  }

  // Skip network-only patterns (payments, admin, account)
  if (NETWORK_ONLY_PATTERNS.some((pattern) => pattern.test(url.pathname))) {
    return;
  }

  // Skip cross-origin requests (analytics, maps, etc.)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Static assets: cache-first
  if (url.pathname.startsWith("/_next/static/") || url.pathname.match(/\.(js|css|png|jpg|jpeg|gif|webp|svg|ico|woff2?)$/)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fetched = await fetch(request);
        if (fetched.ok) cache.put(request, fetched.clone());
        return fetched;
      })
    );
    return;
  }

  // Pages: network-first, fallback to cache
  if (request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(
      caches.open(PAGE_CACHE).then(async (cache) => {
        try {
          const fetched = await fetch(request);
          if (fetched.ok) cache.put(request, fetched.clone());
          return fetched;
        } catch {
          const cached = await cache.match(request);
          if (cached) return cached;
          // Offline fallback page
          return new Response(
            "<!DOCTYPE html><html><head><title>Offline — NetLodge</title></head><body style='font-family:sans-serif;padding:2rem;text-align:center'><h1>You're offline</h1><p>NetLodge needs an internet connection to load this page. Please check your connection and try again.</p><p><a href='/'>Try again</a></p></body></html>",
            { headers: { "Content-Type": "text/html" } }
          );
        }
      })
    );
    return;
  }

  // API GET requests: network-first, fallback to cache (stale-while-revalidate)
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        try {
          const fetched = await fetch(request);
          if (fetched.ok) cache.put(request, fetched.clone());
          return fetched;
        } catch {
          const cached = await cache.match(request);
          return cached || new Response(JSON.stringify({ error: "Offline" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
      })
    );
    return;
  }
});

// Push notification handler
self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "NetLodge", body: event.data.text() };
  }

  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icon-192.png",
    badge: payload.badge || "/icon-72.png",
    data: { url: payload.url || "/" },
    tag: payload.tag,
    requireInteraction: false,
  };

  event.waitUntil(
    self.registration.showNotification(payload.title || "NetLodge", options)
  );
});

// Notification click handler
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    clients.matchAll({ type: "window" }).then((clientList) => {
      // Focus existing tab if open
      for (const client of clientList) {
        if (client.url.includes(url) && "focus" in client) {
          return client.focus();
        }
      }
      // Open new tab
      if (clients.openWindow) {
        return clients.openWindow(url);
      }
    })
  );
});
