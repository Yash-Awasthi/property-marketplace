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
      "/projects",
      "/projects?ready=now",
      "/commercial",
      "/prices",
      "/prices?intent=rent&type=home",
      "/tools",
      "/rera",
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

test("the home page leads to properties, projects and tools", async ({ page }) => {
  await page.goto("/en");
  for (const name of ["Recently listed for sale", "Homes for rent", "New projects", "Popular localities"])
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  await expect(page.locator("main article img").first()).toHaveAttribute("srcset", /960w/);
  for (const part of ["/en/projects", "/en/commercial", "/en/prices", "/en/tools#emi", "/en/rera"])
    await expect(page.locator(`main a[href="${part}"]`).first()).toBeVisible();
});

test("the collage opens every photo and a result shows three", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home");
  const card = page.locator("article").first();
  await expect(card.locator("img")).toHaveCount(3);
  await page.goto((await card.locator("a").getAttribute("href"))!);
  await page.getByRole("button", { name: /all \d+ photos/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("img")).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("one filter can be removed without losing the others", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home&minPrice=20+lakh");
  await page.getByRole("link", { name: /Remove filter Property type/ }).click();
  await expect(page).toHaveURL(/minPrice=20\+lakh/);
  await expect(page).not.toHaveURL(/type=/);
});

test("the loan calculator answers while typing", async ({ page }) => {
  await page.goto("/en/tools");
  await page.getByLabel("Loan amount").fill("25 lakh");
  await page.getByLabel("Yearly interest").fill("8.5");
  await page.getByLabel("Years").fill("20");
  await expect(page.locator("#emi").getByRole("status")).toContainText("₹21,69");
});
