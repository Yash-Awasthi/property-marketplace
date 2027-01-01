import { expect, type Page, test } from "@playwright/test";
import { noWorker, stateOf } from "./people";

test.use(noWorker);

// The build has no key, so on localhost it draws the stand-in map.
const keyed = Boolean(process.env.MAP_SUPPLIER && process.env.MAP_KEY);
const drawn = (page: Page) => page.locator("[data-map=stand-in]");
const surface = (page: Page) => page.getByRole("application", { name: "Map of the results" });
const search = (page: Page) => page.getByRole("button", { name: "Search", exact: true });
const value = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

async function draw(page: Page) {
  await page.getByRole("button", { name: "Draw an area" }).click();
  const corner = page.getByRole("button", { name: "Corner 1 of 4" });
  const at = (await corner.boundingBox())!;
  await page.mouse.move(at.x + 22, at.y + 22);
  await page.mouse.down();
  await page.mouse.move(at.x - 8, at.y + 2, { steps: 4 });
  await page.mouse.up();
  const now = (await corner.boundingBox())!;
  expect(now.x).toBeCloseTo(at.x - 30, 0);
  expect(now.y).toBeCloseTo(at.y - 20, 0);
}

test("a drawn shape outlives a filter, the other language, sharing and going back", async ({ page, browser }) => {
  test.skip(keyed, "the build has the supplier's map");
  await page.goto("/en/search?intent=sale&view=map");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await draw(page);
  // The address follows the map once it rests.
  await expect(page).toHaveURL(/at=/);
  await page.getByRole("link", { name: "Search inside this shape" }).click();
  await page.waitForURL(/shape=/);
  const shape = value(page, "shape")!;

  await page.getByLabel("Bedrooms").selectOption("2");
  await search(page).click();
  await page.waitForURL(/bedrooms=2/);
  expect(value(page, "shape")).toBe(shape);
  expect(value(page, "view")).toBe("map");
  expect(value(page, "at")).toBeTruthy();

  await page.getByRole("banner").getByRole("link", { name: "हिन्दी" }).click();
  await page.waitForURL(/\/hi\/search/);
  expect(value(page, "shape")).toBe(shape);
  expect(value(page, "bedrooms")).toBe("2");

  const other = await browser.newPage();
  await other.goto(page.url().replace("/hi/", "/en/"));
  await expect(other.getByRole("link", { name: /Remove filter Drawn area/ })).toBeVisible();
  await expect(other.getByLabel("Bedrooms")).toHaveValue("2");
  await other.close();

  await page.goBack();
  await page.waitForURL(/\/en\/search/);
  expect(value(page, "shape")).toBe(shape);
  await page.goBack();
  await expect(page).not.toHaveURL(/bedrooms=2/);
  expect(value(page, "shape")).toBe(shape);
});

test("a moved map stays where it is through a new order and a removed filter", async ({ page }) => {
  test.skip(keyed, "the build has the supplier's map");
  await page.goto("/en/search?intent=sale&view=map&bedrooms=1");
  await expect(drawn(page)).toHaveAttribute("data-center", /\d/);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page).toHaveURL(/at=/);

  await page.getByLabel("Order").selectOption("area_low");
  await page.getByRole("button", { name: "Sort" }).click();
  await page.waitForURL(/sort=area_low/);
  await expect(drawn(page)).toHaveAttribute("data-zoom", "13");

  await page.getByRole("link", { name: /Remove filter Bedrooms/ }).click();
  await expect(page).not.toHaveURL(/bedrooms=/);
  expect(value(page, "sort")).toBe("area_low");
  await expect(drawn(page)).toHaveAttribute("data-zoom", "13");
});

test("a map that nobody moved leaves the address alone, also in another size", async ({ page }) => {
  // The address is written right before the places of the new view are asked for.
  const asked = () => page.waitForRequest(/\/search\/map\?/);
  let next = asked();
  await page.goto("/en/search?intent=rent&view=map");
  await next;
  expect(value(page, "at")).toBeNull();

  next = asked();
  await page.getByRole("button", { name: "Large map" }).click();
  await next;
  expect(value(page, "view")).toBe("large");
  expect(value(page, "at")).toBeNull();

  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page).toHaveURL(/at=/);
});

test("a wrong value is named at its field and the rest stays", async ({ page }) => {
  await page.goto("/en/search?intent=sale&type=home&minPrice=cheap&bedrooms=many&box=1,2,3");
  await expect(page.getByLabel("Lowest price", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Lowest price", { exact: true })).toHaveValue("cheap");
  await expect(page.getByLabel("Bedrooms")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Bedrooms")).toHaveValue("many");
  await expect(page.getByLabel("Property type")).toHaveValue("home");
  await expect(page.getByRole("alert").filter({ hasText: "Map area" })).toBeVisible();
  await expect(page.locator("article").first()).toBeVisible();
  await page.getByRole("link", { name: /^Search without it\s*: Map area$/ }).click();
  await expect(page).not.toHaveURL(/box=/);
  expect(value(page, "minPrice")).toBe("cheap");
});

test("the end of the list says how to see more", async ({ page }) => {
  await page.goto("/en/search?intent=sale&type=home");
  await expect(page.getByText("That is everything that matches.")).toBeVisible();
});

test("the map asks once after quick moves, and a group known by its locality opens as a list", async ({ page }) => {
  test.skip(keyed, "the build has the supplier's map");
  const asked: string[] = [];
  const group = { latitude: 21.2514, longitude: 81.6296, count: 4, low: 100_000_000, id: null, exact: false };
  await page.route("**/v1/search/map?**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { items: [group] } });
  });
  await page.goto("/en/search?intent=sale&view=map");
  await expect.poll(() => asked.length).toBe(1);
  await surface(page).focus();
  for (let presses = 0; presses < 5; presses++) await page.keyboard.press("ArrowRight");
  await expect.poll(() => asked.length).toBe(2);
  await page.getByRole("button", { name: "Large map" }).click();
  await page.getByText("Places on the map (1)").click();
  await expect(page.locator("details li").getByRole("link", { name: "4 properties together" })).toHaveAttribute(
    "href",
    /[?&]box=81\.62950,21\.25130,81\.62970,21\.25150/,
  );
});

test("further filters show how many they leave and stay in the address", async ({ page }) => {
  await page.goto("/en/search?intent=buy&view=list");
  await page.getByText("More filters").click();
  const choice = page.getByRole("group", { name: "Furnishing" }).getByLabel(/^Fully furnished/);
  await expect(choice).toHaveAccessibleName(/\d+ results/);
  const count = /(\d+) results/.exec(
    (await choice.getAttribute("aria-label")) ??
      (await choice.evaluate((box) => (box as HTMLInputElement).labels![0]!.textContent!)),
  )![1]!;
  await choice.check();
  await page
    .getByRole("group", { name: "Furnishing" })
    .getByLabel(/^Partly furnished/)
    .check();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForURL(/furnishing=/);
  await expect(page.getByRole("list", { name: "Active filters" })).toContainText(
    "Furnishing: Fully furnished, Partly furnished",
  );
  expect(Number.parseInt(await page.getByRole("status").first().innerText(), 10) || 0).toBeGreaterThanOrEqual(
    Number(count),
  );
});

test("without a map there is nothing to draw with and the list works", async ({ page, baseURL }) => {
  test.skip(keyed, "the build has the supplier's map");
  await page.goto(`${baseURL!.replace("localhost", "127.0.0.1")}/en/search?intent=sale&view=map`);
  await expect(page.getByText("The map is not available now.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Draw an area" })).toHaveCount(0);
  await expect(page.locator("article").first()).toBeVisible();
});

test("the filter button on a phone says whether the panel is open", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/en/search?intent=sale");
  const button = page.getByRole("button", { name: "Filters" });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Bedrooms")).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Bedrooms")).toBeVisible();
});

test.describe("saving", () => {
  test.use({ storageState: stateOf("buyer") });

  for (const [answer, given, frequency] of [
    ["Yes, tell me", true, "daily"],
    ["Save without alerts", false, "off"],
  ] as const) {
    test(`asks for consent: ${answer}`, async ({ page }) => {
      const sent: Record<string, unknown>[] = [];
      await page.route("**/v1/me/consents", (route) => {
        if (route.request().method() === "GET") return route.fulfill({ json: { items: [] } });
        sent.push(route.request().postDataJSON());
        return route.fulfill({ status: 204 });
      });
      await page.route("**/v1/me/searches", (route) => {
        sent.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: {} });
      });
      await page.goto("/en/search?intent=sale&type=home");
      await page.getByRole("button", { name: "Save this search" }).click();
      await page.getByRole("button", { name: answer }).click();
      await expect(page.getByText("Saved.")).toBeVisible();
      expect(sent).toHaveLength(given ? 2 : 1);
      if (given) expect(sent[0]).toEqual({ purpose: "alerts", given: true });
      expect(sent.at(-1)).toMatchObject({ frequency, filters: { intent: "sale", type: "home" } });
    });
  }
});

const city = (page: Page) => page.getByRole("combobox", { name: "City" });
const words = (page: Page) => page.getByRole("searchbox", { name: "Search in words" });

test("a name belongs to the chosen city, which is kept for the next search", async ({ page }) => {
  await page.goto("/en/search?intent=sale");
  await city(page).fill("Raipur");
  await words(page).fill("shankar nagar");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByRole("link", { name: /Remove filter Place: Shankar Nagar, Raipur/ })).toBeVisible();

  await page.goto("/en/search?intent=sale");
  await expect(city(page)).toHaveValue("Raipur");
  await expect(page.getByRole("link", { name: /Remove filter With surroundings/ })).toBeVisible();
  await page.getByRole("link", { name: /Remove filter With surroundings/ }).click();
  await expect(page.getByRole("link", { name: /Remove filter With surroundings/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Remove filter Place: Raipur/ })).toBeVisible();
  // Without the city it is everywhere, and stays so.
  await page.getByRole("link", { name: /Remove filter Place: Raipur/ }).click();
  await expect(city(page)).toHaveValue("");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Property for sale");
});

test("a name that is only in another city is offered, not guessed", async ({ page }) => {
  await page.goto("/en/search?intent=sale");
  await city(page).fill("Durg");
  await words(page).fill("telibandha");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByText("We know no “telibandha” in Durg.")).toBeVisible();
  await page.getByRole("link", { name: "Telibandha in Raipur" }).click();
  await expect(city(page)).toHaveValue("Raipur");
});

test("a search by name offers distance, keeps the filters and finds the way back", async ({ page }) => {
  await page.goto("/en/search?intent=sale&city=Raipur&place=Shankar+Nagar&bedrooms=2");
  await expect(page.getByText("Showing listings whose address mentions Shankar Nagar.")).toBeVisible();
  await page.getByRole("link", { name: "Search by distance instead" }).click();
  await page.waitForURL(/within=3/);
  expect(value(page, "bedrooms")).toBe("2");
  const slider = page.getByRole("slider", { name: /Within/ });
  await slider.fill("8");
  await page.waitForURL(/within=8/);
  expect(value(page, "bedrooms")).toBe("2");
  if (!keyed) {
    // A new pin searches again.
    const before = value(page, "near");
    await page.getByRole("button", { name: "Move the pin" }).click();
    await surface(page).focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Enter");
    await expect.poll(() => value(page, "near")).not.toBe(before);
    expect(value(page, "within")).toBe("8");
  }
  await page.getByRole("link", { name: "Back to the search by name" }).click();
  await expect(page.getByRole("link", { name: /Remove filter Place: Shankar Nagar/ })).toBeVisible();
});

test("another city or place ends a search by distance, and other filters do not", async ({ page }) => {
  await page.goto("/en/search?intent=sale&city=Raipur&place=Shankar+Nagar&bedrooms=2");
  await page.getByRole("link", { name: "Search by distance instead" }).click();
  await page.waitForURL(/within=3/);
  await expect(city(page)).toHaveValue("Raipur");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByRole("link", { name: /Remove filter .*within 3 km/ })).toBeVisible();
  const around = page.url();
  await city(page).fill("Durg");
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page.getByRole("link", { name: /Remove filter Place: Durg/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Remove filter .*within 3 km/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Remove filter Bedrooms/ })).toBeVisible();
  // The address of the first search still says the same after the city of this browser has changed.
  await page.goto(around);
  await expect(page.getByRole("link", { name: /Remove filter .*within 3 km/ })).toBeVisible();
  await page.goto(`${around.replace(/([?&])place=[^&]*/, "$1")}&place=Telibandha`);
  await expect(page.getByRole("link", { name: /Remove filter Place: Telibandha/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Remove filter .*within 3 km/ })).toHaveCount(0);
});

test("near me asks only after the tap, rounds the position and survives a refusal", async ({ browser }) => {
  const allowed = await browser.newContext({
    baseURL: process.env.E2E_URL,
    geolocation: { latitude: 21.24971, longitude: 81.66312 },
    permissions: ["geolocation"],
  });
  const page = await allowed.newPage();
  await page.goto("/en/search?intent=sale");
  await words(page).fill("2 bhk near me under 90 lakh");
  await page.getByRole("button", { name: "Find" }).click();
  await page.waitForURL(/near=81\.665%2C21\.250/);
  expect(value(page, "within")).toBe("5");
  expect(value(page, "beds")).toBe("2");
  await allowed.close();

  const refused = await browser.newContext({ baseURL: process.env.E2E_URL });
  const other = await refused.newPage();
  await other.goto("/en/search?intent=sale&bedrooms=2");
  await expect(other.getByText(/Your position was not given/)).toBeHidden();
  await other.getByRole("link", { name: "Near me" }).click();
  await expect(other.getByText(/Your position was not given/)).toBeVisible();
  await expect(other.getByLabel("Locality or village")).toBeFocused();
  await expect(other.getByLabel("Bedrooms")).toHaveValue("2");
  await refused.close();
});

test("pictures leave room for the words of a result on a small laptop", async ({ page, isMobile }) => {
  test.skip(isMobile, "a phone puts the words below");
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/en/search?intent=buy");
  const card = page.locator("article a", { has: page.locator("img") }).first();
  const [picture, words] = await Promise.all([
    card.locator("> div").first().boundingBox(),
    card.locator("> div").last().boundingBox(),
  ]);
  expect(picture!.x + picture!.width).toBeLessThanOrEqual(words!.x + 1);
  const [field, find] = await Promise.all([
    page.locator("#search-q").boundingBox(),
    page.getByRole("button", { name: "Find", exact: true }).boundingBox(),
  ]);
  expect(Math.abs(field!.y - find!.y)).toBeLessThan(10);
});
