const CACHE_NAME = "uni110-shell-v1";
const CORE = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", event => { event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", event => {
  const req = event.request; const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/functions/")) return;
  if (req.mode === "navigate") { event.respondWith(fetch(req).then(res => { const copy=res.clone(); caches.open(CACHE_NAME).then(c=>c.put("/",copy)); return res; }).catch(() => caches.match("/"))); return; }
  if (CORE.includes(url.pathname)) event.respondWith(caches.match(req).then(cached => cached || fetch(req)));
});
self.addEventListener("push", event => {
  let data = {}; try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data ? event.data.text() : "" }; }
  const title = data.title || "UNI110";
  const options = { body: data.body || "یک اطلاعیه جدید از UNI110 دارید.", icon: "/icon-192.png", badge: "/icon-192.png", dir: "rtl", lang: "fa", tag: data.tag || "uni110-notification", renotify: true, data: { url: data.url || "/#news" }, vibrate: [120,60,120] };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", event => {
  event.notification.close(); const target = new URL((event.notification.data && event.notification.data.url) || "/#news", self.location.origin).href;
  event.waitUntil(clients.matchAll({ type:"window", includeUncontrolled:true }).then(list => {
    for (const client of list) { if ("focus" in client) { client.navigate(target); return client.focus(); } }
    if (clients.openWindow) return clients.openWindow(target);
  }));
});
