import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TABS, tabOf } from "../app/[lang]/account/tabs";
import { askedOf as pricesOf } from "../app/[lang]/prices/view";
import { askedOf as projectsOf } from "../app/[lang]/projects/view";
import { subjectOf } from "../app/[lang]/report/view";
import { nextOf } from "../app/[lang]/sign-in/next";

// What a page makes of its address. Anybody can write one, so odd ones must do nothing.
const ID = "01a2aff7-54cc-7c9b-9919-3514c68a6f5f";

it("goes on after signing in only to a page of this site, in the language of now", () => {
  expect(nextOf("/en/account/saved", "en")).toBe("/en/account/saved");
  expect(nextOf("/hi/search?intent=rent&place=Mowa", "en")).toBe("/en/search?intent=rent&place=Mowa");
  for (const bad of [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "/en//evil.example/..\\",
    "/english",
    "/en/a#b",
    "javascript:alert(1)",
    "",
    null,
    undefined,
    ["/en", "/hi"],
  ])
    expect(nextOf(bad, "hi"), String(bad)).toBe("/hi/account");
});

it("knows the tabs of the account, and only those", () => {
  expect(tabOf([])).toBe(TABS[""]);
  expect(tabOf(["offers", ID])).toBe(TABS.offers);
  expect(tabOf(["saved"])).toBe(TABS.saved);
  for (const path of [["none"], ["constructor"], ["saved", ID], ["offers", ID, "more"]])
    expect(tabOf(path), path.join("/")).toBeUndefined();
});

it("takes the subject of a report only when it is one of ours", () => {
  expect(subjectOf({ type: "offer", id: ID })).toEqual({ type: "offer", id: ID });
  for (const odd of [
    {},
    { type: "offer" },
    { type: "payment", id: ID },
    { type: ["offer"], id: ID },
    { type: "offer", id: "1" },
  ])
    expect(subjectOf(odd)).toBeNull();
});

it("reads the choice of prices, and the usual one from nonsense", () => {
  expect(pricesOf({ intent: "rent", type: "plot", page: "3" })).toEqual({ intent: "rent", type: "plot", page: 3 });
  for (const page of ["0", "-1", "1000", "1e2", "x"])
    expect(pricesOf({ intent: "both", type: "constructor", page })).toEqual({ intent: "sale", type: "flat", page: 1 });
});

it("keeps the page of projects between 0 and 1000", () => {
  const after = (value: unknown) => projectsOf({ after: value as string }, "en").after;
  expect(["20", "-5", "5000", "x", "1.9"].map(after)).toEqual([20, 0, 1000, 0, 1]);
  const { ready, href } = projectsOf({ ready: "now" }, "hi");
  expect(href(ready, 20)).toBe("/hi/projects?ready=now&after=20");
  expect(projectsOf({ ready: "never" }, "hi").href()).toBe("/hi/projects");
});

describe("the page policy", () => {
  afterEach(() => vi.unstubAllEnvs());
  const own = { script: "'sha256-a'", style: "'sha256-b'" };
  const rule = async (name: string) => {
    vi.resetModules();
    const { pagePolicy } = await import("./page-policy");
    return pagePolicy(own)
      .split("; ")
      .find((one) => one.startsWith(`${name} `));
  };

  it("allows only our files and the scripts that the build names", async () => {
    expect(await rule("script-src")).toBe("script-src 'self' 'sha256-a'");
    expect(await rule("style-src")).toBe("style-src 'self' 'sha256-b'");
  });

  it("lets the paid map write its styles, and still no scripts", async () => {
    vi.stubEnv("MAP_SUPPLIER", "mappls");
    expect(await rule("script-src")).toBe("script-src 'self' 'sha256-a' https://*.mappls.com");
    expect(await rule("style-src")).toBe("style-src 'self' 'unsafe-inline' https://*.mappls.com");
    vi.resetModules();
    vi.stubEnv("MAP_SUPPLIER", "google");
    expect(await rule("script-src")).toBe(
      "script-src 'self' 'sha256-a' https://*.googleapis.com https://*.gstatic.com",
    );
  });
});

it("does not start a real site without its address and name", () => {
  const { SITE_URL: _url, SITE_NAME: _name, ...env } = process.env;
  const run = spawnSync(process.execPath, ["start.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("Set SITE_URL and SITE_NAME before the website starts");
});
