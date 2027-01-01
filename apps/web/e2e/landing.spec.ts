import { gzipSync } from "node:zlib";
import { expect, type Page, type Request, test } from "@playwright/test";
import { axe } from "./inspect";
import { noWorker } from "./people";

/** Photos have their own limit. A wide window shows more of them at once. Everything else keeps the one it had before. */
const IMAGES = { phone: 150_000, desktop: 230_000 };
const LIMITS = {
  en: { script: 100_000, font: 50_000, page: 170_000 },
  hi: { script: 100_000, font: 220_000, page: 340_000 },
};

for (const lang of ["en", "hi"] as const) {
  test.describe(lang, () => {
    test("has no accessibility faults, errors or sideways scrolling", async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      page.on("pageerror", (error) => errors.push(error.message));

      for (const path of ["", "/list", "/search?intent=rent&type=plot&place=Raipur"]) {
        await page.goto(`/${lang}${path}`);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        await expect(page.locator("h1")).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const { violations } = await axe(page).analyze();
        expect(violations.map((fault) => `${fault.id}: ${fault.nodes[0]?.html}`)).toEqual([]);
      }
      expect(errors).toEqual([]);
    });

    test("stays inside the download limits", async ({ page, isMobile }) => {
      const used = { script: 0, font: 0, page: 0, image: 0 };
      const counted: Promise<void>[] = [];
      const count = async (request: Request) => {
        const kind = request.resourceType();
        // Caddy compresses text on the real site.
        const text = ["script", "document", "stylesheet"].includes(kind);
        const size = text
          ? gzipSync(await (await request.response())!.body()).length
          : (await request.sizes()).responseBodySize;
        used[kind === "image" ? "image" : "page"] += size;
        if (kind === "script" || kind === "font") used[kind] += size;
      };
      page.on("requestfinished", (request) => counted.push(count(request)));
      await page.goto(`/${lang}`, { waitUntil: "networkidle" });
      await Promise.all(counted);
      console.log(lang, used);
      expect(used.script).toBeGreaterThan(0);
      expect(used.script).toBeLessThan(LIMITS[lang].script);
      // Other tests list homes with Hindi addresses, and those bring its letters to an English page.
      const letters = /[\u0900-\u097f]/.test(await page.locator("main").innerText()) ? "hi" : lang;
      expect(used.font).toBeLessThan(LIMITS[letters].font);
      expect(used.page).toBeLessThan(LIMITS[letters].page);
      expect(used.image).toBeGreaterThan(0);
      expect(used.image).toBeLessThan(isMobile ? IMAGES.phone : IMAGES.desktop);
    });
  });
}

test.describe("speed", () => {
  // It measures time, and the tests beside it take some.
  test.describe.configure({ retries: 2 });
  test("shows text quickly and does not jump on a slow phone connection", async ({ page }) => {
    const session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.addInitScript(() => {
      const seen = { paint: 0, shift: 0 };
      Object.assign(window, { seen });
      new PerformanceObserver((list) => {
        seen.paint = list.getEntries().at(-1)?.startTime ?? 0;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) seen.shift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/en", { waitUntil: "networkidle" });
    const seen = await page.evaluate(() => (window as unknown as { seen: { paint: number; shift: number } }).seen);
    console.log(seen);
    expect(seen.paint).toBeLessThan(2500);
    expect(seen.shift).toBeLessThan(0.1);
  });
});

/** A slow device shows what it has read so far. This is the page read up to a place in it. */
async function readUpTo(page: Page, place: string) {
  await page.route(
    "**/en",
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      await route.fulfill({ response, body: body.slice(0, body.indexOf(place, body.indexOf('id="first"'))) });
    },
    { times: 1 },
  );
  await page.goto("/en");
}

test("the first screen of a phone stands still while the rest of it is being read", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  const title = () => page.locator("#first").evaluate((first) => first.getBoundingClientRect().y);
  await readUpTo(page, "</legend>");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveCount(0);
  const early = await title();
  await page.goto("/en");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();
  expect(Math.abs((await title()) - early)).toBeLessThan(2);
});

test.describe("on a wide screen", () => {
  // The worker would fetch the whole page past the cut.
  test.use(noWorker);
  for (const [width, height] of [
    [641, 900],
    [820, 1180],
    [1366, 768],
  ] as const) {
    test(`the words of the first screen come with the whole search, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const place of ["</h1>", "</legend>", "</form>"]) {
        await readUpTo(page, place);
        await expect(page.locator("#first")).toBeAttached();
        await expect(page.locator("#first")).toBeHidden();
        await expect(page.getByRole("banner")).toBeVisible();
      }
      await page.goto("/en");
      await expect(page.locator("#first")).toBeVisible();
      await expect(page.getByRole("button", { name: "Search", exact: true })).toBeVisible();
    });
  }
});

test("raises the plot that is pointed at or tapped", async ({ page, isMobile }) => {
  await page.goto("/en");
  // The land is drawn once it comes near.
  await page.locator("canvas").scrollIntoViewIfNeeded();
  const card = page.locator("canvas + div");
  await expect(card).toContainText("House");
  const box = (await page.locator("canvas").boundingBox())!;
  const spot = { x: box.width * 0.06, y: box.height * 0.72 };
  if (isMobile) await page.locator("canvas").tap({ position: spot });
  else await page.locator("canvas").hover({ position: spot });
  await expect(card).toContainText("Farmland");
  await expect(card).toContainText("Illustration, not a listing");
  // The press on what is raised opens real ones.
  if (isMobile) await page.locator("canvas").tap({ position: spot });
  else await page.locator("canvas").click({ position: spot });
  await page.waitForURL(/\/en\/search\?.*type=farmland/);
});

test("searches without scripts and keeps the search visible", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/en");
  await page.locator("form").getByText("Rent", { exact: true }).click();
  await page.getByLabel("Property type").selectOption("plot");
  await page.getByLabel("Locality or village").fill("Shankar Nagar");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/search\?intent=rent&type=plot&place=Shankar\+Nagar$/);
  await expect(page.locator("main")).toContainText("Plot for rent in Shankar Nagar");
  await context.close();
});

test("treats odd search text as plain text", async ({ page }) => {
  await page.goto(`/en/search?type=constructor&place=${encodeURIComponent("<img src=x onerror=alert(1)>")}`);
  await expect(page.locator("main")).toContainText("Property for sale in <img src=x onerror=alert(1)>");
  await expect(page.locator("main img")).toHaveCount(0);
});

test("opens in the visitor's language and switches", async ({ browser }) => {
  const context = await browser.newContext({ locale: "hi-IN" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/hi$/);
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await context.close();
});

test("lets keyboard users skip to the content first", async ({ page }) => {
  await page.goto("/en");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
});
