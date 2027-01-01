import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Handler = (event: unknown) => void;

const SITE = "https://site.test";
const full = (name: string | Request) => new URL(typeof name === "string" ? name : name.url, SITE).href;

/** As much of the browser's store as the worker uses. */
class Store {
  files = new Map<string, Response>();
  match = async (name: string) => this.files.get(full(name))?.clone();
  put = async (name: string, answer: Response) => void this.files.set(full(name), answer);
  delete = async (name: string | Request) => this.files.delete(full(name));
  keys = async () => [...this.files.keys()].map((url) => ({ url }));
}
const stores = new Map<string, Store>();
const caches = {
  open: async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Store());
    return stores.get(name)!;
  },
  match: async (name: string, { cacheName }: { cacheName: string }) => stores.get(cacheName)?.match(name),
  delete: async (name: string) => stores.delete(name),
  keys: async () => [...stores.keys()],
};

const handlers: Record<string, Handler> = {};
const shown = vi.fn();
const opened = vi.fn();
const told = vi.fn();
const badge = vi.fn(async () => {});
const worker = {
  addEventListener: (name: string, handler: Handler) => {
    handlers[name] = handler;
  },
  registration: { showNotification: shown },
  clients: { openWindow: opened, get: async () => ({ postMessage: told }) },
  caches,
  location: { origin: SITE, host: "site.test" },
  navigator: { setAppBadge: badge },
};
compileFunction(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), ["self"])(worker);

const push = (json: () => unknown) => handlers.push!({ data: { json }, waitUntil: () => {} });
const click = (url: unknown) =>
  handlers.notificationclick!({ notification: { data: { url }, close: () => {} }, waitUntil: () => {} });

/** What the worker does behind the answer. */
const work: Promise<unknown>[] = [];
const settle = async () => {
  while (work.length) await Promise.all(work.splice(0));
};
const waitUntil = (one: Promise<unknown>) => void work.push(one);
async function ask(path: string, how: { mode?: string; method?: string; cache?: string } = {}) {
  let answer: Promise<Response> | undefined;
  handlers.fetch!({
    request: { url: SITE + path, method: "GET", mode: "navigate", cache: "default", referrer: "", ...how },
    resultingClientId: "page",
    waitUntil,
    respondWith: (value: Promise<Response>) => {
      answer = value;
    },
  });
  const text = await (await answer)?.text();
  await settle();
  return text;
}
const say = async (data: unknown) => {
  handlers.message!({ data, waitUntil });
  await settle();
};

const page = (text: string, headers: Record<string, string> = { "x-keep": "none" }) =>
  new Response(text, { headers: { etag: `W/"${text}"`, ...headers } });
const network = vi.spyOn(globalThis, "fetch");
const headersOf = (call: number) => network.mock.calls[call]![1]!.headers as Record<string, string>;

let clock = Date.now();
beforeEach(async () => {
  vi.useFakeTimers();
  // Later than whatever the test before forgot.
  clock += 86_400_000;
  vi.setSystemTime(clock);
  for (const mock of [shown, opened, told, network]) mock.mockReset();
  badge.mockClear();
  stores.clear();
  const offline = await caches.open("offline-4");
  for (const lang of ["en", "hi"]) await offline.put(`/offline/${lang}.html`, new Response(`offline ${lang}`));
});
afterEach(() => void vi.useRealTimers());

it("takes the name of the site from the message", () => {
  push(() => ({ title: "Another name", text: "A new message", url: "/en/account" }));
  expect(shown).toHaveBeenCalledWith("Another name", expect.objectContaining({ body: "A new message" }));
  push(() => ({ text: "A new message" }));
  expect(shown).toHaveBeenLastCalledWith("site.test", expect.anything());
  expect(badge).toHaveBeenCalledTimes(2);
});

it("shows nothing and does not stop on bad data", () => {
  const broken = () => {
    throw new SyntaxError("not JSON");
  };
  for (const json of [broken, () => null, () => "text", () => ({}), () => ({ text: 5 })]) push(json);
  handlers.push!({ data: null, waitUntil: () => {} });
  expect(shown).not.toHaveBeenCalled();
  expect(badge).not.toHaveBeenCalled();
});

it("opens only addresses of this site", () => {
  click("/en/account");
  expect(opened).toHaveBeenCalledWith("https://site.test/en/account");
  opened.mockClear();
  for (const url of ["https://other.test/", "http://["]) click(url);
  expect(opened).not.toHaveBeenCalled();
});

it("shows its own page only when a page cannot be fetched", async () => {
  network.mockResolvedValueOnce(page("live"));
  expect(await ask("/en/search")).toBe("live");
  vi.advanceTimersByTime(3 * 60_000);
  network.mockRejectedValue(new Error("offline"));
  expect(await ask("/en/search")).toBe("offline en");
  expect(await ask("/hi/account")).toBe("offline hi");
  // Pictures and answers of the API are left to the browser.
  expect(await ask("/v1/search", { mode: "cors" })).toBeUndefined();
});

it("shows a public page again for three minutes without asking, and then asks whether it is still the same", async () => {
  network.mockResolvedValueOnce(page("first"));
  await ask("/en/search?intent=buy");
  vi.advanceTimersByTime(3 * 60_000 - 1);
  expect(await ask("/en/search?intent=buy")).toBe("first");
  expect(network).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  network.mockResolvedValueOnce(new Response(null, { status: 304 }));
  expect(await ask("/en/search?intent=buy")).toBe("first");
  expect(headersOf(1)["if-none-match"]).toBe('W/"first"');
  // The word that it is the same counts as a new page.
  vi.advanceTimersByTime(60_000);
  expect(await ask("/en/search?intent=buy")).toBe("first");
  expect(network).toHaveBeenCalledTimes(2);
});

it("never keeps a page that the site does not allow to be kept", async () => {
  network.mockImplementation(async () => page("mine", {}));
  await ask("/en/account");
  await ask("/en/account");
  expect(network).toHaveBeenCalledTimes(2);
  expect(stores.get("pages-1")?.files.size ?? 0).toBe(0);
});

it("asks anew when somebody loads the page again", async () => {
  network.mockResolvedValueOnce(page("first")).mockResolvedValueOnce(page("second"));
  await ask("/en/property/1");
  expect(await ask("/en/property/1", { cache: "no-cache" })).toBe("second");
});

it("forgets its pages after a change, but not after a seen advert", async () => {
  network.mockImplementation(async () => page("page"));
  await ask("/en");
  await ask("/v1/adverts/1/view", { method: "POST", mode: "cors" });
  await ask("/en");
  expect(network).toHaveBeenCalledTimes(1);
  await ask("/v1/offers/1/price", { method: "PUT", mode: "cors" });
  vi.advanceTimersByTime(1);
  await ask("/en");
  expect(network).toHaveBeenCalledTimes(2);
  await say({ forget: true });
  vi.advanceTimersByTime(1);
  await ask("/en");
  expect(network).toHaveBeenCalledTimes(3);
});

it("does not keep a page that was on its way when something changed", async () => {
  let arrive = (_: Response) => {};
  network.mockReturnValueOnce(
    new Promise((done) => {
      arrive = done;
    }),
  );
  const asked = ask("/en");
  await vi.advanceTimersByTimeAsync(5);
  await say({ forget: true });
  arrive(page("old"));
  await asked;
  network.mockResolvedValueOnce(page("new"));
  vi.advanceTimersByTime(1);
  expect(await ask("/en")).toBe("new");
});

it("does not show a page of the city before", async () => {
  const of = (city: string) => page(city, { "x-keep": city });
  network.mockResolvedValueOnce(of("raipur"));
  await ask("/en");
  network.mockResolvedValueOnce(of("bhilai"));
  await ask("/en/search?locality=bhilai");
  network.mockResolvedValueOnce(of("bhilai"));
  expect(await ask("/en")).toBe("bhilai");
});

it("looks at a kept property again and says when its price or status is another one", async () => {
  const property = (text: string, state: string) => page(text, { "x-keep": "none", "x-state": state });
  network.mockResolvedValueOnce(property("first", "a"));
  await ask("/en/property/1");
  vi.advanceTimersByTime(20_000);
  network.mockResolvedValueOnce(property("other words", "a"));
  expect(await ask("/en/property/1")).toBe("first");
  expect(told).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20_000);
  network.mockResolvedValueOnce(property("new price", "b"));
  expect(await ask("/en/property/1")).toBe("other words");
  expect(told).toHaveBeenCalledWith({ changed: `${SITE}/en/property/1` });
  expect(await ask("/en/property/1")).toBe("new price");
});

it("gets a page early once, and the tap on its link waits for that one", async () => {
  let arrive = (_: Response) => {};
  network.mockReturnValueOnce(
    new Promise((done) => {
      arrive = done;
    }),
  );
  handlers.message!({ data: { early: [`${SITE}/en/property/1`] }, waitUntil });
  await vi.advanceTimersByTimeAsync(5);
  const tapped = ask("/en/property/1");
  await vi.advanceTimersByTimeAsync(5);
  arrive(page("early"));
  expect(await tapped).toBe("early");
  expect(network).toHaveBeenCalledTimes(1);
  expect(network.mock.calls[0]![1]).toMatchObject({ priority: "low" });
  network.mockResolvedValue(page("asked for"));
  await ask("/en/property/2");
  expect(network.mock.calls[1]![1]).not.toHaveProperty("priority");
});

it("keeps the styles a page carried, tells the site of them and gives them to the next page", async () => {
  await say({
    styles: [
      ["all.1.css", "body{}"],
      ["../strange.js", "x"],
    ],
  });
  expect(await ask("/_astro/all.1.css", { mode: "no-cors" })).toBe("body{}");
  network.mockResolvedValueOnce(page("page"));
  await ask("/en");
  expect(headersOf(0)["x-styles"]).toBe("all.1.css");
});

it("keeps no more than forty pages, the newest", async () => {
  network.mockImplementation(async (url) => page(url instanceof Request ? url.url : String(url)));
  for (let at = 0; at < 45; at++) await ask(`/en/property/${at}`);
  const names = [...stores.get("pages-1")!.files.keys()].filter((name) => !name.endsWith("/kept-city"));
  expect(names).toHaveLength(40);
  expect(names).not.toContain(`${SITE}/en/property/4`);
  expect(names).toContain(`${SITE}/en/property/44`);
});
