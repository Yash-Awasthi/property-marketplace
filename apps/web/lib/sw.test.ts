import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

type Handler = (event: unknown) => void;

const handlers: Record<string, Handler> = {};
const shown = vi.fn();
const opened = vi.fn();
const kept = { match: vi.fn(async (path: string) => `kept ${path}`) };
const worker = {
  addEventListener: (name: string, handler: Handler) => {
    handlers[name] = handler;
  },
  registration: { showNotification: shown },
  clients: { openWindow: opened },
  caches: kept,
  location: { origin: "https://site.test", host: "site.test" },
};
new Function("self", readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"))(worker);

const push = (json: () => unknown) => handlers.push!({ data: { json }, waitUntil: () => {} });
const click = (url: unknown) =>
  handlers.notificationclick!({ notification: { data: { url }, close: () => {} }, waitUntil: () => {} });

beforeEach(() => {
  shown.mockClear();
  opened.mockClear();
});

it("takes the name of the site from the message", () => {
  push(() => ({ title: "Another name", text: "A new message", url: "/en/account" }));
  expect(shown).toHaveBeenCalledWith("Another name", expect.objectContaining({ body: "A new message" }));
  push(() => ({ text: "A new message" }));
  expect(shown).toHaveBeenLastCalledWith("site.test", expect.anything());
});

it("shows nothing and does not stop on bad data", () => {
  const broken = () => {
    throw new SyntaxError("not JSON");
  };
  for (const json of [broken, () => null, () => "text", () => ({}), () => ({ text: 5 })]) push(json);
  handlers.push!({ data: null, waitUntil: () => {} });
  expect(shown).not.toHaveBeenCalled();
});

it("opens only addresses of this site", () => {
  click("/en/account");
  expect(opened).toHaveBeenCalledWith("https://site.test/en/account");
  opened.mockClear();
  for (const url of ["https://other.test/", "http://["]) click(url);
  expect(opened).not.toHaveBeenCalled();
});

it("shows its own page only when a page cannot be fetched", async () => {
  const go = (path: string, mode = "navigate") => {
    let answer: Promise<unknown> | undefined;
    handlers.fetch!({
      request: { url: `https://site.test${path}`, method: "GET", mode },
      respondWith: (value: Promise<unknown>) => {
        answer = value;
      },
    });
    return answer;
  };
  const network = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce("live" as never);
  expect(await go("/en/search")).toBe("live");
  network.mockRejectedValue(new Error("offline"));
  expect(await go("/en/search")).toBe("kept /offline/en.html");
  expect(await go("/hi/account")).toBe("kept /offline/hi.html");
  // Prices, pictures and answers of the API are never kept.
  expect(go("/v1/search", "cors")).toBeUndefined();
  network.mockRestore();
});
