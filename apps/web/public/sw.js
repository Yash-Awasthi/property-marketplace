// Shows a public page again without a connection for three minutes, notices while the site is closed, and one page
// of its own when there is no connection. An older page is asked for again first, so nobody sees an old price.
const OFFLINE = "offline-3";
const PAGES = "pages-1";
const STYLES = "styles-1";
const PARTS = [
  "/offline/en.html",
  "/offline/hi.html",
  "/offline/page.css",
  "/offline/page.js",
  "/offline/cut.svg",
  "/icon.svg",
];
const KEEP_MS = 3 * 60_000;
/** A property page younger than this is not checked in the background. */
const SURE_MS = 15_000;
const MOST_PAGES = 40;
const MOST_STYLES = 24;
/** The chosen city changes many pages. Its name stays when the browser ends this worker. */
const CITY = "/kept-city";
/** Changes that nobody sees on a page. */
const UNSEEN = /^\/v1\/(adverts|map-loads|page-faults|uploads)(\/|$)/;

const age = (answer) => Date.now() - Number(answer.headers.get("x-kept-at"));
/** Whatever was asked for before this moment is not shown again. */
let forgetBefore = 0;
/** One request for each address, so that a link pressed while its page is on the way waits for that one. */
const coming = new Map();

self.addEventListener("install", (event) => {
  event.waitUntil(self.caches.open(OFFLINE).then((store) => store.addAll(PARTS)));
  self.skipWaiting?.();
});

self.addEventListener("activate", (event) => {
  const now = [OFFLINE, PAGES, STYLES];
  const old = (names) => names.filter((name) => /^(offline|pages|styles)-/.test(name) && !now.includes(name));
  event.waitUntil(
    Promise.all([
      self.caches.keys().then((names) => Promise.all(old(names).map((name) => self.caches.delete(name)))),
      self.clients.claim?.(),
    ]),
  );
});

function forget() {
  forgetBefore = Date.now();
  coming.clear();
  return self.caches.delete(PAGES);
}

const cityOf = async (store) => (await store.match(CITY))?.headers.get("x-keep");

/** A page as it was kept, however old. Null when it belongs to another city than the one chosen last. */
async function find(url) {
  const store = await self.caches.open(PAGES);
  const page = await store.match(url);
  if (!page || Number(page.headers.get("x-kept-at")) <= forgetBefore) return null;
  return page.headers.get("x-keep") === (await cityOf(store)) ? page : null;
}

async function keep(url, answer, from) {
  const city = answer.headers.get("x-keep");
  if (!city || answer.status !== 200 || from <= forgetBefore) return;
  const headers = new Headers(answer.headers);
  headers.set("x-kept-at", String(from));
  const body = await answer.blob();
  if (from <= forgetBefore) return;
  const store = await self.caches.open(PAGES);
  await store.put(CITY, new Response(null, { headers: { "x-keep": city } }));
  await store.delete(url);
  await store.put(url, new Response(body, { headers }));
  const names = (await store.keys()).filter((name) => !name.url.endsWith(CITY));
  await Promise.all(names.slice(0, Math.max(0, names.length - MOST_PAGES)).map((name) => store.delete(name)));
}

/** Asks the site. A page that is still the same comes as a word, not as a page. */
async function ask(url, old, referrer, early) {
  const from = Date.now();
  const held = await (await self.caches.open(STYLES)).keys();
  const answer = await fetch(url, {
    headers: {
      "x-styles": held.map((request) => request.url.split("/").pop()).join(" "),
      ...(old && { "if-none-match": old.headers.get("etag") }),
    },
    credentials: "same-origin",
    redirect: "manual",
    // What nobody has asked for yet lets everything else pass.
    ...(early && { priority: "low" }),
    ...(referrer && { referrer }),
  });
  return { answer: answer.status === 304 && old ? old : answer, from };
}

/** A page from the site, kept for the next time if the site allows it. */
async function get(url, old, { referrer, wait, early } = {}) {
  const shared = await coming.get(url);
  if (shared) return shared.clone();
  let share;
  const mine = new Promise((done) => {
    share = done;
  });
  coming.set(url, mine);
  const over = () => {
    share(null);
    if (coming.get(url) === mine) coming.delete(url);
  };
  try {
    const { answer, from } = await ask(url, old, referrer, early);
    // Copied only when it is kept, or a large file would lie in the memory of a small phone.
    if (!answer.headers.get("x-keep")) {
      over();
      return answer;
    }
    share(answer.clone());
    const kept = keep(url, answer.clone(), from).then(over, over);
    wait?.(kept);
    return answer;
  } catch (problem) {
    over();
    throw problem;
  }
}

async function show(event, url) {
  const { request } = event;
  const wait = (work) => event.waitUntil(work);
  // Somebody who loads a page again wants the new one.
  const again = ["no-cache", "reload", "no-store"].includes(request.cache);
  const old = await find(url).catch(() => null);
  if (old && !again && age(old) < KEEP_MS) {
    if (old.headers.has("x-state") && age(old) > SURE_MS) wait(check(event, url, old.clone()));
    return old;
  }
  if (again) coming.delete(url);
  return get(url, old, { referrer: request.referrer, wait });
}

/** A kept property is looked at again behind the reader's back. The page says when a price or status is another one. */
async function check(event, url, old) {
  const state = old.headers.get("x-state");
  const fresh = await get(url, old).catch(() => null);
  if (!fresh?.headers.has("x-state") || fresh.headers.get("x-state") === state) return;
  (await self.clients.get(event.resultingClientId))?.postMessage({ changed: url });
}

/** What a page carried in itself, for the next page. A new build has other names, so the oldest go. */
async function keepStyles(files) {
  const store = await self.caches.open(STYLES);
  for (const [file, text] of files) {
    if (!/^[\w.-]+\.css$/.test(file)) continue;
    await store.put(`/_astro/${file}`, new Response(text, { headers: { "content-type": "text/css; charset=utf-8" } }));
  }
  const names = await store.keys();
  await Promise.all(names.slice(0, Math.max(0, names.length - MOST_STYLES)).map((name) => store.delete(name)));
}

/** One after the other, so that they never take the line from what the reader is looking at. */
async function getEarly(urls) {
  for (const url of urls) {
    const old = await find(url).catch(() => null);
    if (!old || age(old) >= KEEP_MS) await get(url, old, { early: true }).catch(() => {});
  }
}

self.addEventListener("message", (event) => {
  const { forget: all, early, styles } = event.data ?? {};
  if (all) event.waitUntil(forget());
  if (styles) event.waitUntil(keepStyles(styles));
  if (early) event.waitUntil(getEarly(early));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method !== "GET") {
    if (url.pathname.startsWith("/v1/") && !UNSEEN.test(url.pathname)) event.waitUntil(forget());
    return;
  }
  const kept = (path) => self.caches.match(path, { cacheName: OFFLINE });
  if (request.mode === "navigate") {
    const page = url.pathname.startsWith("/hi") ? "/offline/hi.html" : "/offline/en.html";
    const answer = /^\/(en|hi)(\/|$)/.test(url.pathname)
      ? show(event, url.origin + url.pathname + url.search)
      : fetch(request);
    event.respondWith(answer.catch(async () => (await kept(page)) ?? Response.error()));
  } else if (PARTS.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(async () => (await kept(url.pathname)) ?? Response.error()));
  } else if (/^\/_astro\/[^/]+\.css$/.test(url.pathname)) {
    event.respondWith(
      self.caches
        .match(url.pathname, { cacheName: STYLES })
        .catch(() => undefined)
        .then((style) => style ?? fetch(request)),
    );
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
  // The number comes with the next page. Until then a dot says that there is something.
  const dot = self.navigator?.setAppBadge?.().catch(() => {});
  event.waitUntil(Promise.all([self.registration.showNotification(name, options), dot]));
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
