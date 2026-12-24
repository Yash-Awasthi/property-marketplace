// Shows notices while the site is closed. It never stores pages, so nobody sees an old price.
self.addEventListener("push", (event) => {
  const { text, url } = event.data?.json() ?? {};
  if (text)
    event.waitUntil(self.registration.showNotification("Naksha", { body: text, icon: "/icon.svg", data: { url } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin);
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});
