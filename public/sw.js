/* Full Send service worker — offline shell only. Never caches API, RPC or wallet traffic. */
const VERSION = "fullsend-v2-6";
/* v3.63: build assets live in their own capped cache (oldest dropped first) so years of deploys can't pile up on a phone. */
const RUNTIME = VERSION + "-rt";
const MAX_RUNTIME = 150;
const trim = (name, max) =>
  caches.open(name).then((c) => c.keys().then((keys) => (keys.length > max ? Promise.all(keys.slice(0, keys.length - max).map((k) => c.delete(k))) : undefined)));
const SHELL = ["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png", "/app-logo-v2.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== RUNTIME).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/.well-known/")) return;

  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
    return;
  }
  // Immutable build assets + icons: cache-first
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(RUNTIME).then((c) => c.put(req, copy)).then(() => trim(RUNTIME, MAX_RUNTIME)).catch(() => undefined);
            }
            return res;
          }),
      ),
    );
  }
});

/* Web Push: due-schedule nudges. Payload is a title/body/url only — opening the app never signs anything. */
self.addEventListener("push", (e) => {
  let d = { title: "Full Send", body: "A scheduled payment is ready to review.", url: "/?tab=scheduled" };
  try { if (e.data) d = { ...d, ...e.data.json() }; } catch { /* plain text */ }
  const url = typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/";
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: "fullsend-due", renotify: true, data: { url } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) { open.focus(); return open.navigate(url).catch(() => undefined); }
      return self.clients.openWindow(url);
    }),
  );
});
