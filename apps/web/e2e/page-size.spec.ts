import { gzipSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

/** The most JavaScript a first visit on a phone may load, in thousands of bytes after gzip (docs/18-speed.md). */
const LIMITS: [name: string, limit: number, address: (page: Page) => Promise<string> | string][] = [
  ["home", 105, () => "/en"],
  ["search", 105, () => "/en/search?intent=buy"],
  [
    "property",
    110,
    async (page) => {
      await page.goto("/en/search?intent=buy&type=home");
      return (await page.locator("article a[href*='/property/']").first().getAttribute("href"))!;
    },
  ],
  ["legal", 90, () => "/en/legal/terms"],
  ["sign-in", 105, () => "/en/sign-in"],
  ["list", 120, () => "/en/list"],
];

for (const [name, limit, address] of LIMITS) {
  test(`the ${name} page stays light`, async ({ page }) => {
    const path = await address(page);
    const sizes: Promise<number>[] = [];
    page.on("response", (response) => {
      if (response.request().resourceType() !== "script") return;
      sizes.push(
        response.body().then(
          (body) => gzipSync(body).length / 1000,
          () => 0,
        ),
      );
    });
    await page.goto(path, { waitUntil: "networkidle" });
    const total = (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0);
    test.info().annotations.push({ type: "size", description: `${name} ${total.toFixed(1)} kB in ${sizes.length}` });
    console.log(`SIZE ${name} ${total.toFixed(1)} kB in ${sizes.length} files`);
    expect(total).toBeLessThan(limit);
  });
}
