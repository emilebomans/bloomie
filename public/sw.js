// Bloomie service worker (Sprint 15): installable app with Today, the Plan,
// the Calendar and session pages readable offline.
//
// Pages: network first; a copy of each successful load of those pages is kept,
// and shown with an "offline" note when the network is gone. Next's built
// assets are immutable, so they're served from the cache once seen.
// Nothing else is cached: API calls, sign-in and form posts always go to the
// network.
const VERSION = "bloomie-v2"; // v2: Sprint 16 menu and addresses
const PAGES = `${VERSION}-pages`;
const ASSETS = `${VERSION}-assets`;
const SHELL = ["/offline.html", "/icon-192.png", "/icon.svg", "/manifest.webmanifest"];
const OFFLINE_PAGES = [/^\/$/, /^\/plan$/, /^\/calendar$/, /^\/plan\/session\/\d+$/];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(ASSETS).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth") || url.pathname.startsWith("/login")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.open(ASSETS).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    const keep = OFFLINE_PAGES.some((re) => re.test(url.pathname)) && !url.search;
    e.respondWith(
      fetch(req)
        .then((res) => {
          // Only keep real pages, not a redirect to the sign-in page.
          if (keep && res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname, { cacheName: PAGES })) || (await caches.match("/offline.html")) || Response.error()),
    );
  }
});
