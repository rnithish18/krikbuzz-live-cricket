const SHELL_CACHE = "krikbuzz-shell-v1";
const DATA_CACHE = "krikbuzz-score-v1";
const SHELL_ASSETS = ["/", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // NEVER cache auth, admin, or WebSocket paths.
  if (
    url.pathname.startsWith("/api/auth") ||
    url.pathname.startsWith("/api/admin") ||
    url.pathname.startsWith("/api/me") ||
    url.pathname.startsWith("/api/groups") ||
    url.pathname.startsWith("/ws")
  ) {
    return;
  }

  // Network-first for matches scorecard snapshot (Offline Score Vault fallback).
  if (url.pathname === "/api/matches") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Skip other dynamic API requests from SW cache.
  if (url.pathname.startsWith("/api/")) return;

  // Network-first with cached shell fallback for app navigation/assets.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || caches.match("/"))
  );
});

// Real Web Push event handler (fires when server VAPID push is configured).
self.addEventListener("push", (event) => {
  let payload = { title: "KRIKBUZZ LIVE", body: "Match update available.", tag: "krikbuzz" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: payload.tag,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow("/"));
});
