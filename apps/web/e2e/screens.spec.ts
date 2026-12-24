import { AxeBuilder } from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { stateOf, type Who } from "./people";

const LANGUAGES = ["en", "hi"] as const;
const SCREENS: { who: Who | null; paths: string[] }[] = [
  {
    who: null,
    paths: [
      "/search?intent=sale",
      "/search?intent=rent&view=map",
      "/compare",
      "/trust",
      "/guides",
      "/legal/privacy",
      "/legal/ranking",
      "/report",
      "/sign-in",
      "/list",
      "/no-such-page",
    ],
  },
  {
    who: "owner",
    paths: [
      "/list",
      "/account",
      "/account/offers",
      "/account/messages",
      "/account/visits",
      "/account/saved",
      "/account/requests",
      "/account/reports",
      "/account/experts",
      "/account/settings",
    ],
  },
  {
    who: "admin",
    paths: [
      "/staff",
      "/staff/offers",
      "/staff/complaints",
      "/staff/joined",
      "/staff/people",
      "/staff/professionals",
      "/staff/plans",
      "/staff/rules",
      "/staff/audit",
      "/staff/switches",
    ],
  },
];

/** Every screen must work without errors, fit the width and pass the accessibility rules. */
async function inspect(page: Page, path: string): Promise<string[]> {
  const faults: string[] = [];
  const onConsole = (message: { type(): string; text(): string }) => {
    const missing = path.endsWith("/no-such-page") && message.text().includes("404");
    if (message.type() === "error" && !missing) faults.push(message.text());
  };
  const onError = (error: Error) => faults.push(error.message);
  page.on("console", onConsole);
  page.on("pageerror", onError);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await page.waitForTimeout(250);
  const landed = new URL(page.url()).pathname;
  if (landed !== path.split("?")[0]) faults.push(`led to ${landed}`);
  if ((await page.locator("h1").count()) !== 1) faults.push("needs exactly one main heading");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) faults.push(`is ${over} pixels too wide`);
  const { violations } = await new AxeBuilder({ page }).analyze();
  faults.push(...violations.map((fault) => `${fault.id}: ${fault.nodes[0]?.html.slice(0, 160)}`));
  page.off("console", onConsole);
  page.off("pageerror", onError);
  return faults.map((fault) => `${path} ${fault}`);
}

const open = (browser: Browser, who: Who | null, options: object) =>
  browser.newContext({ ...options, ...(who && { storageState: stateOf(who) }) });

for (const { who, paths } of SCREENS) {
  for (const lang of LANGUAGES) {
    test(`${who ?? "visitor"} screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
      test.setTimeout(120_000);
      const context = await open(browser, who, { ...contextOptions, isMobile, viewport, userAgent });
      const page = await context.newPage();
      const faults: string[] = [];
      for (const path of paths) {
        faults.push(...(await inspect(page, `/${lang}${path}`)));
        if (process.env.PICTURES) {
          const name = `${lang}${path}`.replace(/\W+/g, "-");
          await page.screenshot({ path: `test-results/pictures/${isMobile ? "phone" : "desktop"}-${name}.png` });
        }
      }
      expect(faults).toEqual([]);
      await context.close();
    });
  }
}

test("a property, its seller and its locality", async ({ page }) => {
  await page.goto("/en/search?intent=sale");
  const link = page.locator("article a[href*='/property/']").first();
  const property = (await link.getAttribute("href"))!;
  const faults: string[] = [];
  for (const path of [property, property.replace("/en/", "/hi/")]) faults.push(...(await inspect(page, path)));
  await page.goto(property);
  const links = await Promise.all(
    ["/seller/", "/locality/"].map((part) => page.locator(`a[href*="${part}"]`).first().getAttribute("href")),
  );
  for (const path of links) faults.push(...(await inspect(page, path!)));
  expect(faults).toEqual([]);
});
