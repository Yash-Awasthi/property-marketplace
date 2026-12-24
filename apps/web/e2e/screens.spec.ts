import { type Browser, expect, test } from "@playwright/test";
import { inspect } from "./inspect";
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
      "/staff/papers",
      "/staff/signals",
      "/staff/land-record",
      "/staff/people",
      "/staff/professionals",
      "/staff/plans",
      "/staff/rules",
      "/staff/audit",
      "/staff/switches",
    ],
  },
];

const open = (browser: Browser, who: Who | null, options: object) =>
  browser.newContext({ ...options, ...(who && { storageState: stateOf(who) }) });

for (const { who, paths } of SCREENS) {
  for (const lang of LANGUAGES) {
    test(`${who ?? "visitor"} screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
      test.setTimeout(150_000);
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
