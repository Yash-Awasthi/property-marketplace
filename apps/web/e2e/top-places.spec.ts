import { type Browser, expect, type Page, test } from "@playwright/test";
import { close, fits, PEOPLE, signInState, staffPage } from "./people";
import { runStack } from "./stack";

// What stands above the results shows to everybody, and views decide an order: this runs on a database of its own.
test.describe.configure({ mode: "default" });

interface Home {
  id: string;
  type: string;
  typedAddress: string;
  views: number;
  low: number;
}

const SORTS = ["best", "newest", "price_low", "price_high", "area_low", "area_high", "views"];

let stop: () => Promise<void>;
let shared: (string | undefined)[];

test.beforeAll(async () => {
  test.setTimeout(180_000);
  shared = [process.env.E2E_URL, process.env.E2E_DATABASE];
  stop = await runStack({}, "test-results/stack-top.log");
});

test.afterAll(async () => {
  // Other files of this worker go on with the shared stack.
  [process.env.E2E_URL, process.env.E2E_DATABASE] = shared;
  await stop?.();
});

const visitor = async (browser: Browser): Promise<Page> =>
  (await browser.newContext({ baseURL: process.env.E2E_URL })).newPage();
const search = async (page: Page, query: string): Promise<{ items: Home[]; top: Home[] }> =>
  (await page.request.get(`/v1/search?intent=sale&${query}`)).json();
/** The addresses in the page, from the top down. */
const order = (page: Page, homes: Home[]) =>
  page.locator("main a[href*='/property/']").evaluateAll(
    (links, ids) => [
      ...new Set(links.flatMap((link) => ids.filter((id) => (link as HTMLAnchorElement).href.includes(id)))),
    ],
    homes.map((home) => home.id),
  );

test("an administrator puts homes on top, where they stay in every order until a filter leaves them out", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const admin = await staffPage(browser, "/en/staff/top", await signInState(browser, PEOPLE.admin));
  await expect(admin.getByText("Nothing is suggested.")).toBeVisible();
  await expect(admin.getByText("Nothing is sponsored.")).toBeVisible();
  const page = await visitor(browser);
  const { items: homes } = await search(page, "sort=price_high");
  expect(homes.length).toBeGreaterThan(3);
  // The cheapest would stand last here, so a place on top is not where the order puts it.
  const [paid, first, second] = [homes.at(-1)!, homes.at(-2)!, homes.at(-3)!];

  const add = async (home: Home, label: RegExp, days?: string) => {
    const form = admin.locator("section").filter({ hasText: "Put a property on top" });
    await form.getByLabel("Address of the property page").fill(`https://site.example/en/property/${home.id}`);
    await form.getByText(label).click();
    if (days) await form.getByLabel("Days from today").fill(days);
    await form.getByLabel("Reason", { exact: true }).fill("Agreed with the seller");
    await form.getByRole("button", { name: "Put it on top" }).click();
    await expect(admin.getByRole("button", { name: `Take it down ${home.typedAddress}` })).toBeVisible();
  };
  await add(second, /^Suggested:/);
  // From the page of the property the form is filled in already.
  await admin.goto(`/en/staff/property/${first.id}`);
  await admin.getByRole("link", { name: "Put it on top of the results" }).click();
  await expect(admin.getByLabel("Address of the property page")).toHaveValue(first.id);
  await add(first, /^Suggested:/);
  await add(paid, /^Sponsored:/, "10");
  await admin.getByRole("button", { name: `Move up: ${first.typedAddress}` }).click();
  await expect(admin.getByRole("button", { name: `Move up: ${first.typedAddress}` })).toBeDisabled();
  await fits(admin);

  for (const sort of SORTS) {
    await page.goto(`/en/search?intent=buy&sort=${sort}`);
    const top = page.locator("[data-top]");
    await expect(top.getByText("Sponsored", { exact: true }), sort).toHaveCount(1);
    await expect(top.getByText("Suggested", { exact: true }), sort).toHaveCount(2);
    expect((await order(page, homes)).slice(0, 3), sort).toEqual([paid.id, first.id, second.id]);
  }
  await fits(page);

  // Only the dearest is left, and a home that the filter leaves out is not on top either.
  const dearest = homes[0]!;
  const { items, top } = await search(page, `minPrice=${dearest.low}`);
  expect([items.map((home) => home.id).includes(dearest.id), top]).toEqual([true, []]);
  await page.goto(`/en/search?intent=buy&minPrice=${dearest.low / 100}`);
  await expect(page.locator("[data-top]")).toHaveCount(0);

  // Another label, and then down again.
  const row = admin.getByRole("listitem").filter({ hasText: second.typedAddress });
  await row.getByText("Change the label or the days").click();
  await row.getByText(/^Sponsored:/).click();
  await row.getByLabel("Reason", { exact: true }).fill("The seller pays now");
  await row.getByRole("button", { name: "Save the change" }).click();
  await expect(admin.getByRole("button", { name: /^Move up/ })).toHaveCount(0);
  await expect.poll(async () => (await search(page, "")).top.length).toBe(3);
  for (const home of [first, second, paid]) {
    await admin.getByRole("button", { name: `Take it down ${home.typedAddress}` }).click();
    await expect(admin.getByRole("listitem").filter({ hasText: home.typedAddress })).toHaveCount(0);
  }
  await expect.poll(async () => (await search(page, "")).top).toEqual([]);
  await close(admin, page);
});

test("a home on top is not lost on the page of a place or of commercial property", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await staffPage(browser, "/en/staff/top", await signInState(browser, PEOPLE.secondAdmin));
  const page = await visitor(browser);
  const { items } = await search(page, "");
  const flat = items.find((home) => home.type === "flat")!;
  const { localityId } = await (await page.request.get(`/v1/properties/${flat.id}`)).json();
  const { items: shops } = await search(page, "type=commercial_unit");
  const homes = [flat, ...shops.slice(0, 1)];
  const paths = [`/en/in/flats-for-sale/x-${localityId}`, "/en/commercial"].slice(0, homes.length);
  for (const [at, home] of homes.entries()) {
    const path = paths[at]!;
    await page.goto(path);
    const link = page.locator(`main a[href*="${home.id}"]`).first();
    await expect(link).toBeVisible();
    await admin.getByLabel("Address of the property page").fill(home.id);
    await admin.getByLabel("Reason", { exact: true }).last().fill("A good example");
    await admin.getByRole("button", { name: "Put it on top" }).click();
    const down = admin.getByRole("button", { name: `Take it down ${home.typedAddress}` });
    await expect(down).toBeVisible();
    // A page is kept for ten seconds.
    await expect(async () => {
      await page.reload();
      await expect(page.locator("main").getByText("Suggested", { exact: true })).toHaveCount(1, { timeout: 500 });
    }).toPass({ timeout: 30_000 });
    await expect(link).toBeVisible();
    await down.click();
    await expect(down).toHaveCount(0);
  }
  await close(admin, page);
});

test("an account counts once in the views of a property, and the most viewed can stand first", async ({ browser }) => {
  test.setTimeout(120_000);
  const [buyer, other] = [
    await staffPage(browser, "/en/account", await signInState(browser, PEOPLE.buyer)),
    await staffPage(browser, "/en/account", await signInState(browser, PEOPLE.reviewer)),
  ];
  const guest = await visitor(browser);
  const home = (await search(guest, "sort=price_high")).items.at(-1)!;
  const path = `/en/property/${home.id}`;
  const views = (page: Page) => page.locator("[data-views]").first();

  await guest.goto(path);
  await expect(views(guest)).toBeHidden();
  for (let visit = 0; visit < 3; visit++) {
    await buyer.goto(path);
    await expect(views(buyer)).toHaveText(/^\s*1 view$/);
  }
  // What others opened is written every ten seconds, and coming back adds nothing.
  await expect(async () => {
    await other.goto(path);
    await expect(views(other)).toHaveText(/^\s*2 views$/, { timeout: 500 });
  }).toPass({ timeout: 30_000 });

  const first = async () => (await search(guest, "sort=views")).items[0];
  await expect.poll(async () => (await first())?.views, { timeout: 30_000 }).toBe(2);
  expect((await first())?.id).toBe(home.id);
  await guest.goto("/en/search?intent=buy");
  await guest.getByRole("combobox", { name: /order/i }).selectOption("views");
  await guest.getByRole("button", { name: "Sort", exact: true }).click();
  await guest.waitForURL(/sort=views/);
  await expect(guest.locator("main").getByText("2 views").first()).toBeVisible();
  await fits(guest);
  await close(buyer, other, guest);
});
