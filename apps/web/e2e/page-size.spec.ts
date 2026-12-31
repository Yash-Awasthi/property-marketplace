import { gzipSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

/** The most JavaScript a first visit on a phone may load, in thousands of bytes after gzip (docs/engineering/architecture.md). */
const LIMITS: [name: string, limit: number, address: (page: Page) => Promise<string> | string][] = [
  ["home", 15, () => "/en"],
  ["search", 15, () => "/en/search?intent=buy"],
  [
    "property",
    15,
    async (page) => {
      await page.goto("/en/search?intent=buy&type=home");
      return (await page.locator("article a[href*='/property/']").first().getAttribute("href"))!;
    },
  ],
  ["legal", 8, () => "/en/legal/terms"],
  ["sign-in", 96, () => "/en/sign-in"],
  ["list", 116, () => "/en/list"],
];

// With a finger, because what is only for a mouse is not loaded on a phone.
test.use({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true });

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
