/* Messaging service worker: web push for new chat messages + offline start-up (app shell cache). */

const CACHE = "kothrix-shell-v2";
const PAGES = "kothrix-pages-v2";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      const keep = new Set([CACHE, PAGES]);
      for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);

const isAsset = (url) =>
  url.pathname.startsWith("/assets/") ||
  url.pathname.startsWith("/icons/") ||
  url.pathname.startsWith("/wallpapers/") ||
  /\.(?:js|css|woff2?|ttf|png|jpe?g|svg|webp|ico|mp3|ogg|wav)$/i.test(url.pathname);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, TURN etc. are never cached here
  if (url.pathname.startsWith("/_serverFn") || url.pathname.startsWith("/api/")) return;

  // Pages: network first (always the newest app), but if the network is slow or gone, open the saved copy.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(PAGES);
        try {
          const res = await Promise.race([
            fetch(req),
            new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 3000)),
          ]);
          if (res && res.ok && res.type === "basic") cache.put(url.pathname, res.clone());
          return res;
        } catch {
          const saved = await cache.match(url.pathname);
          if (saved) return saved;
          // a page that was never saved: open the chat list instead of showing another page's content under this address
          if (url.pathname !== "/home" && (await cache.match("/home"))) return Response.redirect("/home", 302);
          return fetch(req).catch(() => new Response("Offline", { status: 503, headers: { "content-type": "text/plain" } }));
        }
      })(),
    );
    return;
  }

  // Files of the app (scripts, styles, fonts, icons, images): saved on first use, then served instantly.
  if (isAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req);
        if (hit) {
          // refresh in the background for non-hashed files (icons, wallpapers)
          if (!url.pathname.startsWith("/assets/")) fetch(req).then((r) => r.ok && cache.put(req, r)).catch(() => {});
          return hit;
        }
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          return Response.error();
        }
      })(),
    );
  }
});

// The app sends the list of its files so that they work offline even before they were ever used.
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "warm" || !Array.isArray(data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (const href of data.urls) {
        const url = new URL(href, self.location.origin);
        if (url.origin !== self.location.origin || url.pathname.startsWith("/_serverFn") || url.pathname.startsWith("/api/") || !isAsset(url)) continue;
        if (await cache.match(url.href)) continue;
        await cache.add(url.href).catch(() => {});
      }
      const pages = await caches.open(PAGES);
      await pages.add("/home").catch(() => {});
    })(),
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "New message", body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "New message";
  const body = payload.body || "";
  const url = payload.url || "/home";
  const tag = payload.tag || "chat";

  event.waitUntil(
    (async () => {
      // Skip the notification when the matching chat is already open and visible.
      const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const chatOpen = windowClients.some(
        (client) =>
          client.visibilityState === "visible" &&
          new URL(client.url).pathname.startsWith(url),
      );
      if (chatOpen) return;

      await self.registration.showNotification(title, {
        body,
        tag,
        data: { url },
        icon: "/favicon.ico",
        badge: "/favicon.ico",
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/home";
  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windowClients) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
