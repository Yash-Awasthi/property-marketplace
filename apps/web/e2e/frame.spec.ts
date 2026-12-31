import { expect, type Locator, type Page, test } from "@playwright/test";
import { noWorker, stateOf } from "./people";

test.use(noWorker);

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
  const phoneMenu = banner(page)
    .locator("details", { has: page.getByText("Menu", { exact: true }) })
    .last();
  await tabTo(page, phoneMenu.locator("> summary"));
  await page.keyboard.press("Enter");
  await tabTo(page, phoneMenu.getByText("Prices and tools", { exact: true }));
  await page.keyboard.press("Enter");
  await tabTo(page, phoneMenu.getByRole("link", { name: "Prices by locality" }));
  await page.keyboard.press("Enter");
  await expect.poll(() => address(page)).toBe("/en/prices");
});

test("a screen reader meets one menu at a time", async ({ page }) => {
  const converter = banner(page).getByRole("link", { name: "Area converter" });
  const group = banner(page).getByText("Prices and tools", { exact: true }).filter({ visible: true });
  const menu = banner(page).getByText("Menu", { exact: true });
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto("/en/trust");
  await expect(converter).toHaveCount(0);
  await expect(menu).toBeHidden();
  await group.click();
  await expect(converter).toHaveCount(1);
  // Another group closes the first, and Escape or a press beside it closes the last.
  await banner(page).getByText("Rent", { exact: true }).filter({ visible: true }).click();
  await expect(converter).toHaveCount(0);
  await expect(banner(page).getByRole("link", { name: "Furnished" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(banner(page).getByRole("link", { name: "Furnished" })).toHaveCount(0);
  await group.click();
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  await expect(converter).toHaveCount(0);

  await page.setViewportSize({ width: 375, height: 800 });
  await menu.click();
  await expect(converter).toHaveCount(0);
  await group.click();
  await expect(converter).toHaveCount(1);
});

test("every link of the menus and of the bar on a phone leads to a page", async ({ page, request }) => {
  for (const lang of ["en", "hi"]) {
    await page.goto(`/${lang}/trust`);
    const links = await page
      .locator("header details[data-menu] a, nav[data-bar] a")
      .evaluateAll((all) => [...new Set(all.map((link) => (link as HTMLAnchorElement).href.split("#")[0]!))]);
    expect(links.length).toBeGreaterThan(35);
    for (const link of links) expect((await request.get(link)).status(), link).toBe(200);
  }
});

test("the bar on a phone stays in reach, and gives way to the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/en/search?intent=buy");
  const bar = page.getByRole("navigation", { name: "Quick links" });
  await expect(bar).toBeInViewport({ ratio: 0.99 });
  await expect(bar.getByRole("link", { name: "Search" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("combobox").or(page.getByRole("searchbox")).first().focus();
  await expect(bar).toBeHidden();
  await page.goto("/en/list");
  await expect(bar).toHaveCount(0);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto("/en/trust");
  await expect(bar).toBeHidden();
});

test("the bar does not come back under a finger that leaves a field", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/en/feedback");
  const bar = page.getByRole("navigation", { name: "Quick links" });
  await page.getByRole("textbox").first().focus();
  await expect(bar).toBeHidden();
  const send = page.locator("main button[type=submit]");
  await send.evaluate((button) => button.scrollIntoView({ block: "end" }));
  await send.hover();
  await page.mouse.down();
  await page.waitForTimeout(500);
  await expect(bar).toBeHidden();
  await page.mouse.up();
  await expect(bar).toBeVisible();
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

test("the header slides in as far as somebody scrolls up", async ({ page }) => {
  await page.goto("/en/trust", { waitUntil: "networkidle" });
  const header = page.locator("[data-header] > header");
  const seen = () => header.evaluate((it) => Math.round(it.getBoundingClientRect().bottom));
  const scroll = async (to: number) => {
    await page.evaluate((top) => scrollTo({ top, behavior: "instant" }), to);
    await page.waitForTimeout(350);
    return seen();
  };
  expect(await scroll(700)).toBeLessThanOrEqual(0);
  const little = await scroll(650);
  const whole = await header.evaluate((it) => Math.round(it.getBoundingClientRect().height));
  expect(little).toBeGreaterThan(0);
  expect(little).toBeLessThan(whole);
  expect(await scroll(400)).toBe(whole);
  expect(await scroll(370 + 60)).toBeLessThan(whole);
  expect(await scroll(700)).toBeLessThanOrEqual(0);
  // At the top it lies in the page again.
  await scroll(0);
  await expect(page.locator("html[data-top]")).toHaveCount(0);
});

test("scrolling up slowly brings the header a little at a time, with less motion too", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/en/trust", { waitUntil: "networkidle" });
  await page.evaluate(() => scrollTo({ top: 700, behavior: "instant" }));
  await page.waitForTimeout(400);
  // Every frame counts: a header that is seen whole for one of them is a flash.
  const seen = await page.evaluate(async () => {
    const header = document.querySelector("[data-header] > header")!;
    const frame = () => new Promise(requestAnimationFrame);
    const frames: number[] = [];
    const places: number[] = [];
    for (let top = 699; top > 680; top--) {
      scrollTo({ top, behavior: "instant" });
      for (let i = 0; i < 4; i++) {
        await frame();
        frames.push(header.getBoundingClientRect().bottom);
      }
      places.push(scrollY - top);
    }
    return { most: Math.max(...frames), moved: places.filter(Boolean).length };
  });
  expect(seen.most).toBeLessThanOrEqual(20);
  expect(seen.moved).toBe(0);
});

test("the glass of the header dissolves on the way to the top of the photo", async ({ page }) => {
  await page.goto("/en", { waitUntil: "networkidle" });
  const header = page.locator("[data-header] > header");
  const glass = async (top: number) => {
    // Two frames and no more: it hangs on the place of the page, not on time.
    return header.evaluate(async (it, to) => {
      scrollTo({ top: to, behavior: "instant" });
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      return Number(getComputedStyle(it, "::before").opacity);
    }, top);
  };
  await glass(900);
  expect(await glass(600)).toBe(1);
  const steps = [await glass(40), await glass(20), await glass(8)];
  expect(steps[0]).toBeLessThan(1);
  expect(steps[1]).toBeLessThan(steps[0]!);
  expect(steps[2]).toBeLessThan(steps[1]!);
  // The words have the colour for the photo before the glass is gone.
  await expect(page.locator("html[data-clear]")).toHaveCount(1);
  await expect(header).toHaveCSS("color", "color(srgb 1 1 1)");
  await glass(0);
  await expect(page.locator("html[data-top], html[data-clear]")).toHaveCount(0);
});

test("a mouse that only passes the menus opens none, and one that rests changes them at once", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "A phone has one menu and no mouse");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en/trust", { waitUntil: "networkidle" });
  const groups = page.locator("nav > details[data-key]");
  const middle = async (at: number) => {
    const box = (await groups.nth(at).locator("> summary").boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [first, second, end] = [await middle(0), await middle(1), await middle(5)];
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    document.addEventListener("toggle", ({ target }) => (target as HTMLDetailsElement).open && seen.add("open"), true);
  });
  await page.mouse.move(first.x - 60, first.y);
  await page.mouse.move(end.x + 700, first.y, { steps: 25 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size)).toBe(0);

  await page.mouse.move(first.x, first.y);
  await expect(groups.nth(0)).toHaveAttribute("open", "");
  await page.mouse.move(second.x, second.y);
  await expect(groups.nth(1)).toHaveAttribute("open", "");
  await expect(groups.nth(0)).not.toHaveAttribute("open", "");
  await expect(groups.nth(0).locator("> div")).toBeHidden({ timeout: 100 });
  // Down into the menu it stays, and away from it it goes.
  await page.mouse.move(second.x, second.y + 90, { steps: 5 });
  await page.waitForTimeout(300);
  await expect(groups.nth(1)).toHaveAttribute("open", "");
  await page.mouse.move(second.x, 800);
  await expect(groups.nth(1)).not.toHaveAttribute("open", "");
});

test("the button on the photo stays solid below the mouse", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "A phone has no mouse");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en", { waitUntil: "networkidle" });
  const button = page.locator("nav > details[data-key=list] > summary");
  const solid = () => button.evaluate((it) => getComputedStyle(it).backgroundColor.startsWith("rgb("));
  expect(await solid()).toBe(true);
  await button.hover();
  expect(await solid()).toBe(true);
  await expect(page.locator("nav > details[data-key=list]")).toHaveAttribute("open", "");
  expect(await solid()).toBe(true);
});
