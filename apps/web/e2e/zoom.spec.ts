import { type Browser, expect, test } from "@playwright/test";

/** Lines of text are rounded to whole pixels, so a place lower down may differ by a hair. */
const near = (found: number[], expected: number[]) =>
  found.length === expected.length &&
  expected.every((side, index) => Math.abs(found[index]! - side) <= 4 + Math.abs(side) / 100);

/** A window of 1600 by 900 as the browser shows it at a zoom: fewer or more pixels of the page, each larger or smaller. */
async function at(browser: Browser, zoom: number, path: string) {
  const context = await browser.newContext({
    viewport: { width: 1600 / zoom, height: 900 / zoom },
    deviceScaleFactor: zoom,
    reducedMotion: "reduce",
  });
  await context.addInitScript(() => {
    Object.defineProperty(window, "outerWidth", { value: 1600 });
    Object.defineProperty(window, "outerHeight", { value: 900 });
  });
  const page = await context.newPage();
  await page.goto(path, { waitUntil: "networkidle" });
  const places = () =>
    page.evaluate(
      (size) =>
        ["[data-header]", "h1", "main", "main a", "main button", "main section:nth-of-type(2)", ".own-panel"].flatMap(
          (name) => {
            const box = document.querySelector(name)?.getBoundingClientRect();
            return box
              ? [box.left, box.top, box.width, name === "main" ? 0 : box.height].map((side) => side * size)
              : [];
          },
        ),
      zoom,
    );
  return { page, places, end: () => context.close() };
}

for (const [limit, past] of [
  [2, 4],
  [0.5, 0.25],
] as const)
  test(`at ${past * 100}% everything stands where it stands at ${limit * 100}%`, async ({ browser }) => {
    for (const path of ["/en", "/en/search", "/en/legal/terms"]) {
      const [own, scaled] = await Promise.all([at(browser, limit, path), at(browser, past, path)]);
      if (path === "/en")
        for (const { page } of [own, scaled]) {
          await page.locator("select[name=type]").first().click();
          await expect(page.locator(".own-panel")).toBeVisible();
        }
      await expect.poll(async () => near(await scaled.places(), await own.places()), { message: path }).toBe(true);
      await Promise.all([own.end(), scaled.end()]);
    }
  });

test("a page that is zoomed while it is open is scaled back, and is itself again afterwards", async ({ page }) => {
  await page.goto("/en", { waitUntil: "networkidle" });
  const browser = await page.context().newCDPSession(page);
  const zoom = async (by: number) => {
    await page.evaluate(() => {
      Object.defineProperty(window, "outerWidth", { value: 1600, configurable: true });
      Object.defineProperty(window, "outerHeight", { value: 900, configurable: true });
    });
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width: Math.round(1600 / by),
      height: Math.round(900 / by),
      deviceScaleFactor: by,
      mobile: false,
    });
  };
  const size = () => page.locator("h1").evaluate((title) => title.getBoundingClientRect().height * devicePixelRatio);
  const root = () => page.evaluate(() => document.documentElement.style.zoom);
  await zoom(1);
  const usual = await size();
  await zoom(2);
  await expect.poll(size).not.toBe(usual);
  expect(await root()).toBe("");
  const most = await size();
  for (const by of [2.5, 4, 5]) {
    await zoom(by);
    await expect.poll(async () => Math.abs((await size()) / most - 1)).toBeLessThan(0.02);
  }
  await zoom(1);
  await expect.poll(size).toBe(usual);
  expect(await root()).toBe("");
});
