// Shows notices while the site is closed, and one page of its own when there is no connection.
// It never stores pages of the site, so nobody sees an old price.
const OFFLINE = "offline-3";
const PARTS = [
  "/offline/en.html",
  "/offline/hi.html",
  "/offline/page.css",
  "/offline/page.js",
  "/offline/cut.svg",
  "/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(self.caches.open(OFFLINE).then((store) => store.addAll(PARTS)));
});

self.addEventListener("activate", (event) => {
  const old = (names) => names.filter((name) => name.startsWith("offline-") && name !== OFFLINE);
  event.waitUntil(self.caches.keys().then((names) => Promise.all(old(names).map((name) => self.caches.delete(name)))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET") return;
  const kept = (path) => self.caches.match(path, { cacheName: OFFLINE });
  if (request.mode === "navigate") {
    const page = url.pathname.startsWith("/hi") ? "/offline/hi.html" : "/offline/en.html";
    event.respondWith(fetch(request).catch(async () => (await kept(page)) ?? Response.error()));
  } else if (PARTS.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await kept(url.pathname)) ?? Response.error()));
  }
});

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json();
  } catch {}
  const { title, text, url, tag } = message ?? {};
  if (typeof text !== "string" || !text) return;
  // The server sends the name of the site. The address stands in for a message without it.
  const name = typeof title === "string" && title ? title : self.location.host;
  // A message with the tag of an earlier one takes its place, and sounds again.
  const options = { body: text, icon: "/icons/icon-192.png", data: { url }, ...(tag && { tag, renotify: true }) };
  event.waitUntil(self.registration.showNotification(name, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let url;
  try {
    url = new URL(event.notification.data?.url ?? "/", self.location.origin);
  } catch {
    return;
  }
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});
