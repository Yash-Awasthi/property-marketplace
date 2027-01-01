import { expect, test } from "@playwright/test";
import { asksItself, newPerson, stateOf } from "./people";

test.use(asksItself);

test("a closer look opens over the results and leaves them as they were", async ({ page }) => {
  await page.goto("/en/search?intent=sale");
  const look = page.getByRole("button", { name: /^Quick look/ }).first();
  await look.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("listitem").first()).toContainText("₹");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(look).toBeFocused();
  expect(new URL(page.url()).pathname).toBe("/en/search");
});

test("a closer look says when the details cannot be loaded", async ({ page }) => {
  await page.route("**/v1/properties/*", (route) => route.abort());
  await page.goto("/en/search?intent=sale");
  await page
    .getByRole("button", { name: /^Quick look/ })
    .first()
    .click();
  await expect(page.getByRole("dialog").getByText(/could not be loaded/)).toBeVisible();
});

test("what was ticked for a visit is there the next time", async ({ page }) => {
  await page.goto("/en/search?intent=sale");
  await page.goto((await page.locator("[data-card] > a").first().getAttribute("href"))!);
  const list = page.locator("section", { has: page.getByRole("heading", { name: "When you visit" }) });
  await list.getByRole("checkbox").nth(1).check();
  await page.reload();
  await expect(list.getByRole("checkbox").nth(1)).toBeChecked();
  await expect(list.getByRole("checkbox").first()).not.toBeChecked();
});

test("a monthly payment becomes a search with a price", async ({ page }) => {
  await page.goto("/en");
  await page.locator("[data-budget] [data-part=monthly]").fill("50000");
  await expect(page.locator("[data-shows=monthly]")).toHaveText("₹50,000");
  await page.locator("[data-budget] button[type=submit]").click();
  await page.waitForURL((url) => url.pathname === "/en/search" && /max/i.test(url.search));
});

test("the listing form tells what is missing and shows what was given", async ({ page }) => {
  await page.goto("/en/list");
  const side = page.getByRole("complementary");
  const type = side.getByRole("listitem").filter({ hasText: /^Type/ });
  await expect(type).toHaveText("Type: missing");
  await page.locator("form").getByText("Plot", { exact: true }).click();
  await expect(type).toHaveText("Type: given");
  await expect(side.getByText("Plot", { exact: true })).toBeVisible();
});

test.describe("saved properties", () => {
  test.use({ storageState: stateOf("buyer") });
  test("a note stays on the device, and a new price is told", async ({ page }) => {
    await page.goto("/en/search?intent=sale");
    const id = await page.locator("[data-card]").first().getAttribute("data-card");
    let lower = 0;
    // Other tests save and remove for the same person, so this one brings its own list.
    await page.route("**/v1/me/saved", async (route) => {
      const reply = await page.request.get(`/v1/properties?ids=${id}`);
      const { items } = await reply.json();
      await route.fulfill({ json: { items: [{ ...items[0], saleLow: items[0].saleLow - lower }] } });
    });
    await page.goto("/en/account/saved");
    await page.getByText("Write a note").first().click();
    await page
      .getByLabel(/^Note about/)
      .first()
      .fill("Ask about water");
    lower = 100_000_00;
    await page.reload();
    await expect(page.getByText("Your note").first()).toBeVisible();
    await expect(page.getByText(/₹1 lakh lower since/).first()).toBeVisible();
  });
});

test("what was seen lately keeps to the margins of the first page", async ({ page }) => {
  await page.addInitScript(() => {
    const seen = [{ id: "a", path: "/search", name: "2 BHK flat in Kachna", at: Date.now() }];
    localStorage.setItem("recent", JSON.stringify(seen));
  });
  for (const width of [360, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/en");
    const left = async (name: string) => (await page.getByRole("heading", { name }).boundingBox())!.x;
    expect(await left("Seen lately")).toBeCloseTo(await left("Recently listed for sale"), 0);
  }
});

test("every list that opens shows an arrow, and the menus fit in one row", async ({ page }) => {
  await page.setViewportSize({ width: 1261, height: 800 });
  for (const lang of ["en", "hi"]) {
    await page.goto(`/${lang}`);
    const marks = await page.evaluate(() => {
      const shown = (part: Element) => part.checkVisibility();
      const drawn = (part: Element) => getComputedStyle(part, "::after").maskImage !== "none";
      const menus = [...document.querySelectorAll("header summary")].filter(shown);
      const lists = [...document.querySelectorAll("select")].filter(shown);
      return {
        menus: menus.length,
        lists: lists.length,
        bare: menus.filter((menu) => !drawn(menu)).length,
        plain: lists.filter((list) => getComputedStyle(list).backgroundImage === "none").length,
        high: document.querySelector("header")!.clientHeight,
      };
    });
    expect(marks.menus).toBeGreaterThan(5);
    expect(marks.lists).toBeGreaterThan(0);
    expect(marks).toMatchObject({ bare: 0, plain: 0 });
    expect(marks.high).toBeLessThan(90);
  }
});

test("the numbers for an emergency stand on two lines and can be called", async ({ page }) => {
  await page.goto("/en");
  const lines = page.locator("footer li", { has: page.locator('a[href^="tel:"]') });
  await expect(lines).toHaveText(["In danger, call 112", "Online fraud, call 1930"]);
});

test("every place with a property has a price and a line", async ({ page }) => {
  await page.goto("/en/prices?type=plot");
  const places = page.locator("main li", { hasText: /\d+ propert(y|ies)/ });
  await expect(places.first()).toBeVisible();
  expect(await places.filter({ hasText: /Usual ₹/ }).count()).toBe(await places.count());
});

test("signing out is in the menu of the account", async ({ browser }) => {
  const { page } = await newPerson(browser, "Leaver", { slow: false });
  await page.goto("/en/account", { waitUntil: "networkidle" });
  if (await page.getByText("All pages", { exact: true }).isVisible())
    await page.getByLabel("All pages", { exact: true }).check({ force: true });
  // The page can hear that the session ended before the answer is there.
  await page.evaluate(() => {
    const ask = window.fetch;
    window.fetch = async (...asked) => {
      const answer = await ask(...asked);
      const [input] = asked;
      if ((input instanceof Request ? input.url : String(input)).endsWith("/sessions/current"))
        await new Promise((done) => setTimeout(done, 1500));
      return answer;
    };
  });
  await page.locator("[data-sign-out]").click();
  await page.waitForURL(/\/en$/);
  expect((await page.context().cookies()).some(({ name }) => name === "signed_in")).toBe(false);
  await page.context().close();
});

test("prices start with Raipur and follow the district, the type and the kind of offer", async ({ page }) => {
  await page.goto("/en/prices", { waitUntil: "networkidle" });
  const heading = page.getByRole("heading", { level: 2, name: /Raipur district/ });
  await expect(heading).toBeVisible();
  await page.getByRole("link", { name: "For rent" }).click();
  await expect(page).toHaveURL(/intent=rent/);
  await page.getByRole("link", { name: "Plot", exact: true }).click();
  await expect(page).toHaveURL(/intent=rent.*type=plot/);
  await expect(page.getByRole("link", { name: "For rent" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: /District/ }).click();
  await page.getByRole("option", { name: "Korba" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /Korba district/ })).toBeVisible();
  await page.goBack();
  await expect(heading).toBeVisible();
});
