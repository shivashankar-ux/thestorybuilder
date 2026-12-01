const CACHE_NAME = "sb-console-shell-v4";
const SHELL_PAGE = "/db";
const STATIC_URLS = [
  "/db/manifest.json",
  "/db/app-icon-192.png",
  "/db/logo-mark.png",
  "/db/logo-full.png",
  "/db/vendor/supabase-2.45.4.js",
  "/db/vendor/chart-4.4.4.js",
  "/db/vendor/sortable-1.15.2.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        // Only clear this app's own old caches.
        Promise.all(names.filter((n) => n.startsWith("sb-console-") && n !== CACHE_NAME).map((n) => caches.delete(n)))
      )
      .then(() => self.clients.claim())
  );
});

function save(event, key, response) {
  if (!response.ok || response.redirected || response.type !== "basic") return;
  // Clone before the page starts reading the body, otherwise clone() throws.
  const copy = response.clone();
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(key, copy)).catch(() => {}));
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== "GET") return;

  // Never touch other origins (Supabase, fonts, CDNs). A fetch made in here is
  // checked against the CSP connect-src, not script-src/style-src, so passing
  // them through this worker blocks files the page itself is allowed to load.
  if (url.origin !== self.location.origin) return;

  // Page: network first, so a fix is never hidden by an old copy. Saved copy only when offline.
  if (request.mode === "navigate") {
    if (url.pathname !== "/db" && url.pathname !== "/db/" && url.pathname !== "/db/index.html") return;
    event.respondWith(
      fetch(request)
        .then((response) => {
          save(event, SHELL_PAGE, response);
          return response;
        })
        .catch(async () => (await caches.match(SHELL_PAGE)) || Response.error())
    );
    return;
  }

  // Only the console's own static files are cached. Data and /api/ always go live.
  if (!url.pathname.startsWith("/db/")) return;

  // Library filenames include their version, so a saved copy never goes stale.
  if (url.pathname.startsWith("/db/vendor/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            save(event, request, response);
            return response;
          })
      )
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        save(event, request, response);
        return response;
      })
      .catch(async () => (await caches.match(request)) || Response.error())
  );
});
