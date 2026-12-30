import { expect, test } from "@playwright/test";
import { inspect } from "./inspect";

const LANGUAGES = ["en", "hi"] as const;
const PATHS = [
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
  "/help",
  "/guides",
  "/legal/privacy",
  "/legal/ranking",
  "/legal/fair",
  "/listing-prices",
  "/feedback",
  "/services",
  "/advertise",
  "/places",
  "/report",
  "/sign-in",
  "/list",
  "/no-such-page",
];

for (const lang of LANGUAGES) {
  test(`visitor screens, ${lang}`, async ({ browser, contextOptions, isMobile, viewport, userAgent }) => {
    test.setTimeout(150_000);
    const context = await browser.newContext({ ...contextOptions, isMobile, viewport, userAgent });
    const page = await context.newPage();
    const faults: string[] = [];
    for (const path of PATHS) {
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

test("the gallery opens every photo and a result shows the first", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home");
  const card = page.locator("article").first();
  await expect(card.locator("img")).toHaveCount(1);
  await page.goto((await card.locator("a").getAttribute("href"))!);
  await page.getByRole("button", { name: /all \d+ photos/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("img")).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("one photo can be reported by a visitor", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home");
  await page.goto((await page.locator("article a[href*='/property/']").first().getAttribute("href"))!);
  await page.getByRole("button", { name: /all \d+ photos/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Report" })).toHaveCount(0);
  await dialog.locator("li button").nth(1).click();
  await dialog.getByRole("link", { name: "Report" }).click();
  await expect(page).toHaveURL(/\/en\/report\?type=media&id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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

test("a badge opens to show its date and what it does not prove", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home");
  await page.locator("article a[href*='/property/']").first().click();
  const badge = page.locator("details", { has: page.locator("summary", { hasText: /^Identity\d/ }) }).first();
  await badge.locator("summary").click();
  await expect(badge).toContainText(/\d{4}/);
  await expect(badge).toContainText("Does not prove that they own the property.");
});

test("a farmland page says who may buy it before any contact", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=farmland");
  await page.locator("article a[href*='/property/']").first().click();
  await expect(page.getByRole("heading", { name: "Who may buy this farmland" })).toBeVisible();
});

test("the home page marks its examples and names the RERA guide for what it is", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByRole("table", { name: /^Example only/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "How to check a RERA number" })).toHaveAttribute("href", "/en/rera");
});

test("a property can be removed on the comparison page", async ({ page }) => {
  await page.goto("/en/search?intent=buy&type=home");
  // Homes of other tests can leave the site meanwhile.
  const links = page.locator("article", { hasText: "Demonstration" }).locator("a[href*='/property/']");
  const ids: string[] = [];
  for (const at of [0, 1]) ids.push((await links.nth(at).getAttribute("href"))!.slice(-36));
  await page.goto(`/en/compare?ids=${ids.join(",")}`);
  await expect(page.locator("main")).not.toContainText("1970");
  await page
    .getByRole("button", { name: /^Remove / })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`ids=${ids[1]}$`));
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(1);
});
