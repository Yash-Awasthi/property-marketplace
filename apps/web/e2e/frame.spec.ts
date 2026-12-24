import { expect, type Locator, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

const banner = (page: Page) => page.getByRole("banner");
const hindi = (page: Page) => banner(page).getByRole("link", { name: "हिन्दी" });
const english = (page: Page) => banner(page).getByRole("link", { name: "English" });

/** The address without the site, as the person sees it. */
const address = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
};

async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 30; presses++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("The keyboard never reaches it");
}

const ADDRESSES = [
  "",
  "/search?intent=buy&type=home&minPrice=20+lakh",
  "/search?intent=rent&view=map",
  "/projects?ready=now",
  "/commercial",
  "/prices?intent=rent&type=home",
  "/tools#emi",
  "/compare?ids=1%2C2",
  "/report?type=offer&id=7",
  "/legal/privacy",
  "/sign-in?next=%2Fen%2Faccount%2Fsaved",
  "/list",
];

test("the language link keeps the whole address on each kind of page", async ({ page }) => {
  for (const path of ADDRESSES) {
    await page.goto(`/en${path}`);
    await hindi(page).click();
    await expect.poll(() => address(page)).toBe(`/hi${path}`);
    await english(page).click();
    await expect.poll(() => address(page)).toBe(`/en${path}`);
  }
});

test("the language link keeps a property and its place on the page", async ({ page }) => {
  await page.goto("/en/search?intent=buy");
  const property = (await page.locator("article a[href*='/property/']").first().getAttribute("href"))!;
  await page.goto(`${property}#facts`);
  await hindi(page).click();
  await expect.poll(() => address(page)).toBe(`${property.replace("/en/", "/hi/")}#facts`);
});

test("the language link follows an address changed after loading", async ({ page }) => {
  await page.goto("/en/tools");
  await expect(hindi(page)).toHaveAttribute("href", "/hi/tools");
  await page.evaluate(() => history.replaceState(null, "", "/en/tools?area=900#cost"));
  await hindi(page).click();
  await expect.poll(() => address(page)).toBe("/hi/tools?area=900#cost");
});

test("the header works with the keyboard alone", async ({ page }) => {
  await page.goto("/en/search?intent=rent&view=map");
  await page.keyboard.press("Tab");
  await expect(page.locator('a[href="#content"]')).toBeFocused();
  await tabTo(page, hindi(page));
  await page.keyboard.press("Enter");
  await expect.poll(() => address(page)).toBe("/hi/search?intent=rent&view=map");

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/en/tools");
  await tabTo(page, banner(page).locator("summary"));
  await page.keyboard.press("Enter");
  await tabTo(page, banner(page).getByRole("link", { name: "Prices" }));
  await page.keyboard.press("Enter");
  await expect.poll(() => address(page)).toBe("/en/prices");
});

test("a screen reader meets one menu at a time", async ({ page }) => {
  const tools = banner(page).getByRole("link", { name: "Tools" });
  await page.goto("/en/trust");
  await expect(tools).toHaveCount(1);
  await expect(banner(page).locator("summary")).toBeHidden();
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(tools).toHaveCount(0);
  await banner(page).locator("summary").click();
  await expect(tools).toHaveCount(1);
});

test("the header shows unread notices and the mark of a restricted account", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("owner") });
  const page = await context.newPage();
  await page.route("**/v1/me/notifications", (route) => route.fulfill({ json: { items: [], unread: 3 } }));
  await page.route("**/v1/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({
      response,
      json: { ...me, status: "restricted", restriction: { reason: "A paper did not match.", until: null } },
    });
  });
  await page.goto("/en/tools");
  await expect(banner(page).getByRole("link", { name: /^My account.*3 unread notices$/ })).toBeVisible();
  await expect(banner(page)).toContainText("Your account is restricted.");
  await expect(banner(page)).toContainText("A paper did not match.");
  await expect(banner(page).getByRole("link", { name: "Appeal this decision" })).toHaveAttribute("href", "/en/appeal");

  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});

test("a visitor's header asks nothing about an account", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/v1/me")) asked.push(request.url());
  });
  await page.goto("/en/trust", { waitUntil: "networkidle" });
  await expect(banner(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(asked).toEqual([]);
});
