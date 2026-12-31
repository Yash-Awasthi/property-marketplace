import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const folder = mkdtempSync(join(tmpdir(), "send-page-"));
let page: typeof import("./send-page");

beforeAll(async () => {
  const files = join(folder, "dist/client/_astro");
  mkdirSync(files, { recursive: true });
  writeFileSync(join(files, "all.1.css"), "body{color:red}\n");
  writeFileSync(
    join(folder, "dist/parts.json"),
    JSON.stringify({
      needs: { "page.js": ["a.js"], "a.js": ["b.js"], "b.js": ["a.js"], "island.js": ["b.js"], "tab.js": ["c.js"] },
      source: { "app/tab.tsx": ["tab.js"], "map.css": ["map.2.css"] },
    }),
  );
  vi.spyOn(process, "cwd").mockReturnValue(folder);
  page = await import("./send-page");
});
afterAll(() => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

const link = '<link rel="stylesheet" href="/_astro/all.1.css">';
const html = (body = "") =>
  `<head>${link}<script type="module" src="/_astro/page.js"></script></head><body>${body}</body>`;
const early = (sent: string) => [...sent.matchAll(/modulepreload" href="\/_astro\/([^"]+)"/g)].map(([, file]) => file);

it("writes styles into the page and names their hash", () => {
  const sent = page.complete(html(), "");
  expect(sent.html).toContain('<style data-file="all.1.css">body{color:red}</style>');
  expect(sent.html).not.toContain(link);
  expect(sent.hashes).toEqual([`'sha256-${createHash("sha256").update("body{color:red}").digest("base64")}'`]);
});

it("leaves out styles the browser holds, and those that are not there", () => {
  expect(page.complete(html(), "other.css all.1.css").html).toContain(link);
  const strange = '<link rel="stylesheet" href="/_astro/gone.css">';
  expect(page.complete(`<head>${strange}</head>`, "").html).toContain(strange);
});

it("names every script the page needs once, also when files ask for each other", () => {
  expect(early(page.complete(html(), "").html)).toEqual(["a.js", "b.js"]);
});

it("names the files of a part that starts at once, and not of one that waits", () => {
  const island = (how: string) =>
    `<astro-island uid="1" component-url="/_astro/island.js" renderer-url="/_astro/react.js" client="${how}"></astro-island>`;
  expect(early(page.complete(html(island("load")), "").html)).toEqual(["island.js", "react.js", "a.js", "b.js"]);
  const waits = page.complete(html(island("wanted")), "").html;
  expect(early(waits)).toEqual(["a.js", "b.js"]);
  expect(waits).not.toContain("island.js react.js");
  expect(page.complete(html(island("visible")), "", [], ["map.css"]).html).toContain(
    '<meta name="later" content="island.js react.js map.2.css">',
  );
  expect(early(page.complete(html(), "", ["app/tab.tsx", "app/strange.tsx"]).html)).toContain("c.js");
});

it("only names what the page may need later, at its end and once", () => {
  const sent = page.complete(html(), "", ["app/tab.tsx"], ["app/tab.tsx", "map.css", "not-in-this-build.ts"]).html;
  expect(sent).toMatch(/<meta name="later" content="map\.2\.css"><\/body>$/);
  expect(sent.indexOf("modulepreload")).toBeGreaterThan(sent.indexOf("<body>"));
  expect(page.complete(html(), "", [], ["not-in-this-build.ts"]).html).not.toContain("later");
});

it("gives equal pages one name and packs them without loss", async () => {
  expect(page.nameOf(html())).toBe(page.nameOf(html()));
  expect(page.nameOf(html())).not.toBe(page.nameOf(html("x")));
  expect(brotliDecompressSync(await page.pressed(html("संपत्ति"))).toString()).toBe(html("संपत्ति"));
});
