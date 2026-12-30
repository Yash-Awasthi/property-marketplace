import { expect, test } from "@playwright/test";
import { stateOf } from "./people";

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
