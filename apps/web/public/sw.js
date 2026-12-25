// Shows notices while the site is closed. It never stores pages, so nobody sees an old price.
self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data?.json();
  } catch {}
  const { title, text, url } = message ?? {};
  if (typeof text !== "string" || !text) return;
  // The server sends the name of the site. The address stands in for a message without it.
  const name = typeof title === "string" && title ? title : self.location.host;
  event.waitUntil(self.registration.showNotification(name, { body: text, icon: "/icon.svg", data: { url } }));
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
