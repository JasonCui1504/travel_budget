// Offline copies: with a connection everything comes from the network as
// usual. The copies are written once a day by app/OfflineCopy.tsx.
// Trip alerts: shows the notifications sent by lib/alerts.ts (at the end).
const CACHE = "travel-offline";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const saved = (path) => caches.match(path, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true });

const NOT_SAVED = `<!doctype html><meta name="viewport" content="width=device-width"><title>Offline</title>
<body style="background:#0d1110;color:#deeade;font:16px system-ui;padding:3rem 1.5rem;text-align:center">
<p>You're offline, and this page isn't saved on this device.</p><p><a style="color:#8aa498" href="/trips">Saved trips</a></p>`;

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request).catch(
        async () => (await saved(url.pathname)) ?? new Response(NOT_SAVED, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })
      )
    );
  } else if (url.pathname.startsWith("/_next/static/")) {
    // The page's scripts, styles and fonts: file names change with their content, so a saved one is never stale.
    e.respondWith(saved(url.pathname).then((r) => r ?? fetch(e.request)));
  }
});

self.addEventListener("push", (e) => {
  const { title, body, url } = e.data.json();
  e.waitUntil(self.registration.showNotification(title, { body, icon: "/icon-192.png", data: { url } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const there = open.find((c) => c.url.split(/[?#]/)[0] === url);
      return there ? there.focus() : self.clients.openWindow(url);
    })
  );
});
