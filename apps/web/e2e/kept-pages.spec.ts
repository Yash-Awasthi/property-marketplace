import { expect, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

/** The worker of the site is there and holds the styles of the page. */
const settled = async (page: Page) => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("styles-1")).keys()).length)).not.toBe(0);
};
const dressed = (page: Page) => page.evaluate(() => getComputedStyle(document.body).fontFamily);

test("a page seen a moment ago is there without a connection, with its styles", async ({ page, context }) => {
  await page.goto("/en/legal/privacy");
  const font = await dressed(page);
  await settled(page);
  await page.goto("/en/legal/terms");
  const heading = (await page.getByRole("heading", { level: 1 }).textContent())!;
  await page.goto("/en/legal/privacy");
  await context.setOffline(true);
  await page.goto("/en/legal/terms");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  expect(await dressed(page)).toBe(font);
  await page.goto("/en/legal/grievance");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No connection");
});

test("a page opened twice without a worker keeps its styles", async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: "block", baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) refused.push(message.text());
  });
  await page.goto("/en/legal/privacy");
  const font = await dressed(page);
  await page.goto("/en");
  await page.goto("/en/legal/privacy");
  expect(await dressed(page)).toBe(font);
  expect(refused).toEqual([]);
  await context.close();
});

test("nothing of an account is kept on the device", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("buyer"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto("/en");
  await settled(page);
  expect((await page.goto("/en/account/visits"))!.headers()["cache-control"]).toContain("no-store");
  await page.goto("/en");
  const kept = await page.evaluate(async () => {
    const names: string[] = [];
    for (const store of await caches.keys()) {
      for (const { url } of await (await caches.open(store)).keys()) names.push(new URL(url).pathname);
    }
    return names;
  });
  expect(kept.filter((name) => /account|staff|\/v1\//.test(name))).toEqual([]);
  await context.close();
});

test("another tab of the account opens without a new page, and the back button returns", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stateOf("buyer"), baseURL: process.env.E2E_URL });
  const page = await context.newPage();
  await page.goto("/en/account/saved", { waitUntil: "networkidle" });
  const heading = page.getByRole("heading", { level: 1 });
  const first = (await heading.textContent())!;
  await page.evaluate(() => Object.assign(window, { same: true }));
  await page.locator("[data-tabs] a[href='/en/account/visits']").click();
  await expect(page).toHaveURL(/\/en\/account\/visits$/);
  await expect(heading).not.toHaveText(first);
  await expect(page.locator("[data-tabs] a[aria-current=page]")).toHaveAttribute("href", "/en/account/visits");
  await page.goBack();
  await expect(page).toHaveURL(/\/en\/account\/saved$/);
  await expect(heading).toHaveText(first);
  expect(await page.evaluate(() => "same" in window)).toBe(true);
  await context.close();
});
