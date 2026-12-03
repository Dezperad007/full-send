/* Full Send service worker — offline shell only. Never caches API, RPC or wallet traffic. */
const VERSION = "fullsend-v2-8";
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

/* Web Push (v3.64, themed): payloads carry a title/body/url/tag and an optional signed snooze token — never amounts or addresses.
   Tapping opens the app; nothing here signs or sends. "Snooze 1h" asks the server for one more nudge on this device. */
self.addEventListener("push", (e) => {
  let d = { title: "Full Send", body: "A scheduled payment is ready to review.", url: "/?tab=scheduled", tag: "fs-due", actions: [{ action: "review", title: "Review" }] };
  try { if (e.data) d = { ...d, ...e.data.json() }; } catch { /* plain text */ }
  const url = typeof d.url === "string" && /^\/(?!\/)/.test(d.url) ? d.url : "/";
  const actions = (Array.isArray(d.actions) ? d.actions : []).filter((a) => a && (a.action === "review" || (a.action === "snooze" && d.snooze))).slice(0, 2).map((a) => ({ action: a.action, title: String(a.title).slice(0, 24) }));
  e.waitUntil((async () => {
    // v3.65: if a Full Send tab is already visible, don't also put a notification on the lock screen.
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (list.some((c) => c.focused || c.visibilityState === "visible")) return;
    await self.registration.showNotification(String(d.title).slice(0, 80), {
      body: String(d.body).slice(0, 200), icon: "/icons/icon-192.png", badge: "/icons/badge-96.png",
      tag: typeof d.tag === "string" ? d.tag.slice(0, 32) : "fs-due", renotify: true, actions, data: { url, snooze: d.snooze || null },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  if (e.action === "snooze" && data.snooze) {
    e.waitUntil(
      self.registration.pushManager.getSubscription().then((sub) => sub && fetch("/api/push/snooze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint, token: data.snooze }) })).catch(() => undefined),
    );
    return;
  }
  const url = data.url || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) { open.focus(); return open.navigate(url).catch(() => undefined); }
      return self.clients.openWindow(url);
    }),
  );
});
