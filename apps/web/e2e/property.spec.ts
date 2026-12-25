import { type Browser, expect, type Page, test } from "@playwright/test";
import { inspect } from "./inspect";
import { stateOf, type Who } from "./people";

/** A small phone. */
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
const TYPES = ["home", "flat", "plot", "farmland", "building", "commercial_unit", "project"];

test.describe.configure({ mode: "serial" });

interface Found {
  id: string;
  type: string;
  typedAddress: string;
  frozen: boolean;
}

const open = async (browser: Browser, who?: Who, more: { javaScriptEnabled?: boolean } = {}): Promise<Page> => {
  const context = await browser.newContext({
    ...PHONE,
    ...more,
    ...(who && { storageState: stateOf(who) }),
    baseURL: process.env.E2E_URL,
    timezoneId: "Asia/Kolkata",
  });
  return context.newPage();
};

const listed = async (page: Page): Promise<Found[]> => {
  const found: Found[] = [];
  for (const intent of ["sale", "rent"]) {
    const reply = await page.request.get(`/v1/search?intent=${intent}`);
    found.push(...(await reply.json()).items);
  }
  return found;
};

const pathOf = async (page: Page, address: string) => {
  const found = (await listed(page)).find((item) => item.typedAddress === address);
  expect(found, `no public property at ${address}`).toBeTruthy();
  return `/en/property/${found!.id}`;
};

const HOUSE = "Demonstration house, Lane 3, Shankar Nagar, Raipur";
const PLOT = "Demonstration plot, near the ring road, Saddu, Raipur";
const FIELD = "Demonstration field, canal side, Mandir Hasaud, Raipur";
const BUILDING = "Demonstration building, Main road, Pandri, Raipur";

test("every kind of property fits a small phone in both languages", async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await open(browser);
  const found = await listed(page);
  const faults: string[] = [];
  for (const type of TYPES) {
    const one = found.find((item) => item.type === type && !item.frozen);
    expect(one, `no ${type} in the demonstration data`).toBeTruthy();
    for (const lang of ["en", "hi"]) faults.push(...(await inspect(page, `/${lang}/property/${one!.id}`)));
  }
  expect(faults).toEqual([]);
  await page.context().close();
});

test("the full cost has a line for each charge and says who gets it", async ({ browser }) => {
  const page = await open(browser);
  await page.goto(await pathOf(page, HOUSE));
  const seller = page.locator("#sellers li").first();
  await seller.getByText(/With taxes and brokerage, about/).click();
  for (const text of [
    "Stamp duty",
    "Registration fee",
    "No brokerage, says the seller",
    "To the state government",
    "None",
  ])
    await expect(seller.locator("dl")).toContainText(text);
  await page.context().close();
});

test("land shows what is not given, and the map waits", async ({ browser }) => {
  const page = await open(browser);
  await page.goto(await pathOf(page, FIELD));
  const facts = page.locator("#facts");
  await expect(facts.locator("div").filter({ hasText: "Road access" }).last()).toContainText("Not given");
  await expect(facts.locator("div").filter({ hasText: "Land use" }).last()).toContainText("Agricultural");
  await expect(facts.locator("div").filter({ hasText: "Boundary" }).last()).toContainText("Drawn on the map");
  await expect(facts).toContainText("Not given means");
  await expect(page.locator("#place").getByRole("button", { name: "Show the map" })).toBeVisible();
  await expect(page.locator(".maplibregl-canvas, [data-map=stand-in]")).toHaveCount(0);
  await page.locator("#place").scrollIntoViewIfNeeded();
  await expect(page.locator(".maplibregl-canvas, [data-map=stand-in]")).toHaveCount(1);
  await page.context().close();
});

test("a signed-in person contacts in two taps, and the text is kept until it was sent", async ({ browser }) => {
  const page = await open(browser, "buyer");
  // An old browser cannot make a random id.
  await page.addInitScript(() =>
    Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined, writable: true }),
  );
  await page.goto(await pathOf(page, PLOT));
  await page.getByRole("link", { name: "Contact the seller" }).click();
  const message = page.getByRole("textbox", { name: /^Message to / });
  await message.fill("May I see the plot on Sunday?");
  await page.reload();
  await expect(message).toHaveValue("May I see the plot on Sunday?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.waitForURL(/\/account\/messages\//);
  await expect(page.getByText("May I see the plot on Sunday?")).toBeVisible();
  await page.context().close();
});

test("without scripts the facts, costs and map link are there", async ({ browser }) => {
  const page = await open(browser, undefined, { javaScriptEnabled: false });
  await page.goto(await pathOf(page, PLOT));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Saddu");
  await page.getByText(/With taxes and brokerage, about/).click();
  await expect(page.getByText("Registration fee")).toBeVisible();
  await expect(page.locator("#facts")).toContainText("Road access");
  await expect(page.getByRole("link", { name: /Open in a full map/ })).toBeVisible();
  // Playwright's search by text passes over <noscript>, which a browser without scripts shows.
  const note = page.locator("#sellers noscript > p");
  await expect(note).toBeVisible();
  expect(await note.textContent()).toContain("To send a message, turn on JavaScript");
  await page.context().close();
});

test("a frozen property takes no new contact", async ({ browser }) => {
  const page = await open(browser);
  const frozen = (await listed(page)).find((item) => item.frozen);
  expect(frozen, "no frozen property in the demonstration data").toBeTruthy();
  const path = `/en/property/${frozen!.id}`;
  expect(await inspect(page, path)).toEqual([]);
  await expect(page.getByText(/New contact is paused/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Contact/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "See sellers" })).toBeVisible();
  await page.context().close();
});

test("a closed page shows the kind, size and locality only", async ({ browser }) => {
  const seller = await open(browser, "broker");
  await seller.goto("/en/account");
  const mine = await (await seller.request.get("/v1/me/offers")).json();
  const offer = mine.items.find((item: { typedAddress: string }) => item.typedAddress === BUILDING);
  if (offer.status !== "closed") {
    const status = await seller.evaluate(async (id) => {
      const reply = await fetch(`/v1/offers/${id}/close`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ reason: "withdrawn" }),
      });
      return reply.status;
    }, offer.id);
    expect(status).toBe(200);
  }
  await seller.context().close();

  const page = await open(browser);
  const path = `/en/property/${offer.propertyId}`;
  expect((await page.request.get(path)).status()).toBe(410);
  // The browser names the status of the page itself as a failed request.
  expect((await inspect(page, path)).filter((fault) => !fault.includes("status of 410"))).toEqual([]);
  await expect(page.getByText("This property is no longer available.")).toBeVisible();
  const main = page.locator("main");
  await expect(main).not.toContainText("Main road");
  await expect(main).toContainText("5,200 sq ft");
  for (const part of ["#sellers", "#facts", "#place", "#history", 'a[href*="/seller/"]'])
    await expect(main.locator(part)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Save|Compare|Contact)/ })).toHaveCount(0);
  await page.context().close();
});
