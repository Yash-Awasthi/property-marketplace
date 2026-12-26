import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const web = new URL("../", import.meta.url);
const source = /source:\s*("\/.*"),/.exec(readFileSync(new URL("proxy.ts", web), "utf8"))![1]!;
const policy = new RegExp(`^${JSON.parse(source)}$`);

it("gives the page policy to every page, also when its address ends like a file", () => {
  for (const path of ["/en", "/hi/search", "/en/a.html", "/en/shared-visit/abc.def", "/x.php", "/en/robots.txt"]) {
    expect(policy.test(path), path).toBe(true);
  }
});

it("leaves the files of the site alone", () => {
  const own = readdirSync(new URL("public/", web), { withFileTypes: true }).map((item) =>
    item.isDirectory() ? `/${item.name}/any.txt` : `/${item.name}`,
  );
  const made = ["/robots.txt", "/sitemap.xml", "/icon.svg", "/sitemaps/pages.xml", "/_next/static/a.js", "/v1/home"];
  for (const path of [...own, ...made, "/refresh", "/page-report"]) expect(policy.test(path), path).toBe(false);
});
