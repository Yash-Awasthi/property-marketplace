import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ID = "00000000-0000-7000-8000-000000000001";
const CITY = "00000000-0000-7000-8000-0000000000c1";
const at = (path: string) => new URL(path, "http://localhost");
const page = (text: string, more: ResponseInit = {}) => new Response(text, { headers: { "x-made": "yes" }, ...more });

async function load(env: Record<string, string> = { REFRESH_SECRET: "x".repeat(30) }) {
  vi.resetModules();
  for (const name of ["REFRESH_SECRET", "SWITCHES", "PAGE_KEEP_SECONDS"]) vi.stubEnv(name, env[name] ?? "");
  if (!env.PAGE_KEEP_SECONDS) delete process.env.PAGE_KEEP_SECONDS;
  return { ...(await import("./kept-pages")), ...(await import("./kept")) };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("gives a kept page with its headers for ten seconds, and then a new one", async () => {
  const { keyOf, keepPage, keptPage } = await load();
  const place = keyOf(at(`/en/property/${ID}`), "GET", undefined)!;
  expect(keptPage(place)).toBeNull();
  expect(await (await keepPage(place, async () => page("first"))).text()).toBe("first");
  for (let visit = 0; visit < 2; visit++) {
    const kept = keptPage(place)!;
    expect(kept.headers.get("x-made")).toBe("yes");
    expect(await kept.text()).toBe("first");
  }
  vi.advanceTimersByTime(10_001);
  expect(keptPage(place)).toBeNull();
});

it("tells languages and cities apart, and keeps nothing else", async () => {
  const { keyOf } = await load();
  const path = `/en/property/${ID}`;
  const keys = [
    keyOf(at(path), "GET", undefined),
    keyOf(at(path), "GET", CITY),
    keyOf(at(`/hi/property/${ID}`), "GET", CITY),
  ];
  expect(new Set(keys.map((place) => place!.key)).size).toBe(3);
  expect(keyOf(at(path), "HEAD", undefined)).toBeNull();
  expect(keyOf(at(`${path}?from=share`), "GET", undefined)).toBeNull();
  expect(keyOf(at(path), "GET", "made-up")).toBeNull();
  for (const other of ["/en", "/en/account", "/en/property/none", `/en/account/offers/${ID}`]) {
    expect(keyOf(at(other), "GET", undefined)).toBeNull();
  }
});

it("lets go of a page when its property changes, also while the page is being made", async () => {
  const { keyOf, keepPage, keptPage, forget } = await load();
  const place = keyOf(at(`/en/property/${ID}`), "GET", undefined)!;
  await keepPage(place, async () => page("old price"));
  forget(["property:00000000-0000-7000-8000-000000000002"]);
  expect(keptPage(place)).not.toBeNull();
  forget([`property:${ID}`]);
  expect(keptPage(place)).toBeNull();
  await keepPage(place, async () => {
    forget([`property:${ID}`]);
    return page("old price");
  });
  expect(keptPage(place)).toBeNull();
});

it("keeps no fault, no closed page and no page that sets a cookie", async () => {
  const { keyOf, keepPage, keptPage } = await load();
  const place = keyOf(at(`/en/property/${ID}`), "GET", undefined)!;
  for (const answer of [
    page("gone", { status: 410 }),
    page("fault", { status: 503 }),
    page("own", { headers: { "set-cookie": "a=b" } }),
  ]) {
    expect(await (await keepPage(place, async () => answer)).text()).toBeTruthy();
    expect(keptPage(place)).toBeNull();
  }
  await expect(keepPage(place, () => Promise.reject(new Error("fault")))).rejects.toThrow("fault");
  expect(keptPage(place)).toBeNull();
});

it("keeps nothing without the secret or with the switch off", async () => {
  for (const env of [
    {},
    { REFRESH_SECRET: "x", SWITCHES: "publicPages=off" },
    { REFRESH_SECRET: "x", PAGE_KEEP_SECONDS: "0" },
  ]) {
    const { keyOf } = await load(env as Record<string, string>);
    expect(keyOf(at(`/en/property/${ID}`), "GET", undefined)).toBeNull();
  }
});
