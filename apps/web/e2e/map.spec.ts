import { expect, type Page, test } from "@playwright/test";
import { axe } from "./inspect";
import { noWorker, stateOf } from "./people";

test.use(noWorker);

// The build has no key, so on localhost it draws the stand-in map.
const keyed = Boolean(process.env.MAP_SUPPLIER && process.env.MAP_KEY);
const SEARCH = "/en/search?intent=sale&view=map";
const drawn = (page: Page) => page.locator("[data-map=stand-in]");
const surface = (page: Page) => page.getByRole("application", { name: "Map of the results" });

const GROUPS = [
  { latitude: 21.2514, longitude: 81.6296, count: 7, low: 100_000_000, id: null, exact: true },
  {
    latitude: 21.2516,
    longitude: 81.6299,
    count: 1,
    low: 200_000_000,
    id: "00000000-0000-7000-8000-000000000001",
    exact: true,
  },
];

test.describe("the stand-in map", () => {
  test.skip(keyed, "the build has the supplier's map");

  test("appears on the built site", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    await page.goto(SEARCH);
    await expect(drawn(page)).toBeVisible();
    await expect(drawn(page)).toHaveAttribute("data-zoom", "12");
    const { violations } = await axe(page).analyze();
    expect(violations.map((fault) => `${fault.id}: ${fault.nodes[0]?.html}`)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("is moved, zoomed and drawn on with keys only", async ({ page }) => {
    await page.goto(SEARCH);
    await expect(drawn(page)).toHaveAttribute("data-center", /\d/);
    const start = (await drawn(page).getAttribute("data-center"))!;
    await surface(page).focus();
    await page.keyboard.press("ArrowRight");
    await expect(drawn(page)).not.toHaveAttribute("data-center", start);
    await page.keyboard.press("+");
    await expect(drawn(page)).toHaveAttribute("data-zoom", "13");
    await page.keyboard.press("-");
    await expect(drawn(page)).toHaveAttribute("data-zoom", "12");

    await page.getByRole("button", { name: "Draw an area" }).press("Enter");
    const inside = page.getByRole("link", { name: "Search inside this shape" });
    await expect(inside).toHaveAttribute("href", /shape=(-?[\d.]+,-?[\d.]+;?){4}$/);
    const square = await inside.getAttribute("href");
    const corner = page.getByRole("button", { name: "Corner 1 of 4" });
    await corner.press("Shift+ArrowLeft");
    await expect(inside).not.toHaveAttribute("href", square!);
    await corner.press("Enter");
    await page.getByRole("button", { name: "Add a corner" }).press("Enter");
    await expect(page.getByRole("button", { name: /^Corner \d of 5$/ })).toHaveCount(5);
    await page.getByRole("button", { name: "Corner 2 of 5" }).press("Delete");
    await page.getByRole("button", { name: "Corner 1 of 4" }).press("Delete");
    await expect(page.getByRole("button", { name: /^Corner \d of 3$/ })).toHaveCount(3);
    // Three are the least.
    await page.getByRole("button", { name: "Corner 1 of 3" }).press("Delete");
    await expect(inside).toHaveAttribute("href", /shape=(-?[\d.]+,-?[\d.]+;?){3}$/);
  });

  test("has buttons that move and zoom", async ({ page }) => {
    await page.goto(SEARCH);
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(drawn(page)).toHaveAttribute("data-zoom", "13");
    const start = (await drawn(page).getAttribute("data-center"))!;
    await page.getByRole("button", { name: "Move north" }).press("Enter");
    await expect(drawn(page)).not.toHaveAttribute("data-center", start);
  });

  test("opens groups and lists the same places", async ({ page }) => {
    await page.route("**/v1/search/map?**", (route) => route.fulfill({ json: { items: GROUPS } }));
    await page.goto(SEARCH);
    // Beside the list the groups on the map are enough.
    await expect(page.locator("[data-pin]")).toHaveCount(1);
    await expect(page.getByText("Places on the map")).toHaveCount(0);
    await page.getByRole("button", { name: "Large map" }).click();
    await page.getByText("Places on the map (2)").click();
    await expect(page.locator("details li").getByRole("link", { name: /₹/ })).toHaveAttribute(
      "href",
      `/en/property/${GROUPS[1]!.id}`,
    );
    await page.getByRole("button", { name: "7 properties together: zoom in" }).press("Enter");
    await expect(drawn(page)).toHaveAttribute("data-zoom", "14");
    await expect(drawn(page)).toHaveAttribute("data-center", "81.62960,21.25140");
    await expect(surface(page)).toBeFocused();
  });

  test("grows over the page, lights up what is in sight in the list, and closes again", async ({ page }) => {
    await page.goto(SEARCH);
    await page.getByRole("button", { name: "Large map" }).click();
    await expect(page).toHaveURL(/view=large/);
    const whole = page.getByRole("dialog", { name: "Results and map" });
    await expect(whole).toBeVisible();
    const lit = page.locator("[data-lit]");
    const card = whole.locator("[data-card]");
    await expect(lit.first()).toHaveAttribute("data-pin", (await card.first().getAttribute("data-card"))!);
    await card.last().scrollIntoViewIfNeeded();
    await expect(page.locator(`[data-lit][data-pin="${await card.last().getAttribute("data-card")}"]`)).toHaveCount(1);
    await expect(page.locator(`[data-lit][data-pin="${await card.first().getAttribute("data-card")}"]`)).toHaveCount(0);

    await page.reload();
    await expect(whole).toBeVisible();
    await expect(lit.first()).toBeVisible();
    const { violations } = await axe(page).analyze();
    expect(violations.map((fault) => `${fault.id}: ${fault.nodes[0]?.html}`)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(whole).toHaveCount(0);
    await expect(lit).toHaveCount(0);
    await expect(page.locator("[inert]")).toHaveCount(0);
    await expect(page).toHaveURL(/view=map/);
  });

  test("turns the page of the list and keeps the large map", async ({ page }) => {
    // The page after this one, whatever the number of results is.
    await page.route("**/en/search?**", async (route) => {
      const reply = await route.fetch();
      const body = (await reply.text()).replace(
        /(<nav[^>]*data-pages[^>]*>)[\s\S]*?<\/nav>/,
        '$1<a href="/en/search?intent=sale&view=large&sort=newest" data-kept-link="/en/search?intent=sale&sort=newest">Next page</a></nav>',
      );
      await route.fulfill({ response: reply, body });
    });
    await page.goto(SEARCH.replace("view=map", "view=large"));
    const whole = page.getByRole("dialog", { name: "Results and map" });
    await expect(whole).toBeVisible();
    await expect(page.locator("[data-lit]").first()).toBeVisible();
    await page.evaluate(() => Object.assign(window, { stayed: true }));
    await whole.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(/sort=newest/);
    await expect(page).toHaveURL(/view=large/);
    expect(await page.evaluate(() => "stayed" in window)).toBe(true);
    await expect(whole).toBeVisible();
    await expect(whole.getByRole("button", { name: /^Quick look/ }).first()).toBeVisible();
    const top = await whole.locator("[data-card]").first().getAttribute("data-card");
    await expect(page.locator(`[data-lit][data-pin="${top}"]`)).toHaveCount(1);
    await page.goBack();
    await expect(page).not.toHaveURL(/sort=newest/);
    await expect(whole).toBeVisible();
  });

  test("keeps moving while an arrow is held or the dot is pushed, and stops after", async ({ page }) => {
    await page.goto(SEARCH);
    const at = async () => (await drawn(page).getAttribute("data-center"))!.split(",").map(Number) as [number, number];
    const east = page.getByRole("button", { name: "Move east" });
    await east.click();
    const start = await at();
    await east.click();
    const step = (await at())[0] - start[0];
    await east.hover();
    await page.mouse.down();
    await expect.poll(async () => (await at())[0]).toBeGreaterThan(start[0] + 3 * step);
    await page.mouse.up();
    const rest = await at();
    await page.waitForTimeout(200);
    expect(await at()).toEqual(rest);

    const dot = (await page.locator("[aria-label='Move east'] ~ span").boundingBox())!;
    await page.mouse.move(dot.x + 20, dot.y + 20);
    await page.mouse.down();
    await page.mouse.move(dot.x - 10, dot.y - 10, { steps: 3 });
    await expect.poll(async () => (await at())[0]).toBeLessThan(rest[0] - step);
    await page.mouse.up();
    const end = await at();
    expect(end[1]).toBeGreaterThan(rest[1]);
    await page.waitForTimeout(200);
    expect(await at()).toEqual(end);
  });

  test("goes to a tehsil found by typing, and searches inside its outline", async ({ page }) => {
    await page.goto(SEARCH);
    await page.getByRole("button", { name: "State: Chhattisgarh" }).waitFor();
    await page.getByRole("button", { name: "District", exact: true }).click();
    await page.getByRole("combobox", { name: "Find a district" }).fill("nowhere");
    await expect(page.getByText("Nothing with this name.")).toBeVisible();
    await page.getByRole("combobox", { name: "Find a district" }).fill("raipur");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("link", { name: "Search in Raipur" })).toHaveAttribute("href", /shape=/);
    await page.getByRole("button", { name: "Tehsil", exact: true }).press("ArrowDown");
    await page.getByRole("option", { name: "Arang" }).click();
    await expect(page.getByRole("link", { name: "Search in Arang" })).toHaveAttribute("href", /shape=/);
    await page.getByRole("button", { name: "Tehsil: Arang" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await page.getByRole("button", { name: "Tehsil: Arang" }).click();
    await page.getByRole("option", { name: "Whole district" }).click();
    await expect(page.getByRole("link", { name: "Search in Raipur" })).toBeVisible();
  });

  test("says how sure the edge of a tehsil is, and shows a state that is too large to search", async ({ page }) => {
    const pick = async (list: string, name: string) => {
      await page.getByRole("button", { name: new RegExp(`^${list}`) }).click();
      await page.getByRole("option", { name, exact: true }).click();
    };
    const joined = page.getByText("This edge is joined from the tehsil's villages.");
    const unknown = page.getByText("The edge of this tehsil is not known yet");
    await page.goto(SEARCH);
    await page.getByRole("button", { name: "State: Chhattisgarh" }).waitFor();
    // It is chosen already when the page opens, and shows its edge when it is chosen again.
    await expect(page.getByRole("button", { name: "Draw an area" })).toBeVisible();
    await pick("State", "Chhattisgarh");
    await expect(page.getByRole("button", { name: "Change the shape" })).toBeVisible();
    await pick("District", "Raipur");
    await pick("Tehsil", "Kharora");
    await expect(joined).toBeVisible();
    await expect(page.getByRole("link", { name: "Search in Kharora" })).toHaveAttribute("href", /shape=/);
    // The edge of Patan is published as it is.
    await pick("District", "Durg");
    await pick("Tehsil", "Patan");
    await expect(page.getByRole("link", { name: "Search in Patan" })).toBeVisible();
    await expect(joined).toBeHidden();
    await pick("District", "Korba");
    await pick("Tehsil", "Darri");
    await expect(unknown).toBeVisible();
    await expect(page.getByRole("link", { name: "Search in Korba" })).toBeVisible();
    await pick("State", "Goa");
    await expect(unknown).toBeHidden();
    await expect(page.getByRole("link", { name: "Search in Goa" })).toBeVisible();
    await pick("State", "Chhattisgarh");
    await expect(page.getByRole("link", { name: "Search this part of the map" })).toBeVisible();
    // The outline is there, only too large to search in.
    await expect(page.getByRole("button", { name: "Change the shape" })).toBeVisible();
  });

  test("places the pin of a new listing with keys", async ({ browser }) => {
    const context = await browser.newContext({ storageState: stateOf("owner"), baseURL: process.env.E2E_URL });
    const page = await context.newPage();
    await page.goto("/en/list");
    for (const choice of ["Sale", "Plot", "Owner"]) {
      await page.locator("main").getByText(choice, { exact: true }).click();
    }
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("combobox", { name: /locality or village|इलाका या गाँव/i }).fill("tatiband");
    await page.getByRole("option", { name: /Tatibandh/ }).click();
    const longitude = page.getByLabel("Longitude");
    await expect(drawn(page)).toBeVisible();
    await page.getByRole("application", { name: "Map for placing the pin" }).focus();
    const before = Number(await longitude.inputValue());
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => Number(await longitude.inputValue())).toBeGreaterThan(before);
    await context.close();
  });

  for (const [fault, why] of [
    ["down", "the supplier is down"],
    ["silent", "the key is refused or the budget is used up"],
  ] as const) {
    test(`keeps the list when ${why}`, async ({ page }) => {
      await page.addInitScript((value) => Object.assign(window, { mapFault: value }), fault);
      await page.goto(SEARCH);
      await expect(page.getByText("The map could not be loaded.")).toBeVisible({ timeout: 25_000 });
      await expect(surface(page)).toBeHidden();
      await expect(page.locator("article").first()).toBeVisible();
    });
  }

  test("shows the list only, without a key, at any other address", async ({ page, baseURL }) => {
    await page.goto(`${baseURL!.replace("localhost", "127.0.0.1")}${SEARCH}`);
    await expect(page.getByText("The map is not available now.")).toBeVisible();
    await expect(drawn(page)).toHaveCount(0);
    await expect(page.locator("article").first()).toBeVisible();
  });
});

/**
 * Pictures along the northern and eastern border. The stored pictures are accepted only after a
 * person has compared each one with the official map of the Survey of India; a difference stops
 * the release.
 */
test.describe("the official border", () => {
  test.skip(!keyed, "needs a build with the supplier's key");

  const PLACES = [
    ["ladakh-north", 77.8, 35.5],
    ["aksai-chin", 79.3, 35.2],
    ["kashmir-west", 73.9, 34.4],
    ["uttarakhand", 80.2, 30.4],
    ["sikkim", 88.6, 27.9],
    ["arunachal-west", 92.1, 27.8],
    ["arunachal-east", 96.6, 28.3],
    ["nagaland-east", 95.0, 26.3],
  ] as const;

  for (const [name, longitude, latitude] of PLACES) {
    test(name, async ({ page }) => {
      const box = [longitude - 0.01, latitude - 0.01, longitude + 0.01, latitude + 0.01].join(",");
      await page.route("**/v1/search/map?**", (route) => route.fulfill({ json: { items: [] } }));
      await page.goto(`${SEARCH}&box=${box}`);
      const frame = surface(page);
      await frame.focus();
      for (let zoom = 14; zoom >= 8; zoom--) {
        await page.waitForLoadState("networkidle");
        if (zoom <= 12) await expect(frame).toHaveScreenshot(`${name}-${zoom}.png`);
        await page.keyboard.press("-");
      }
    });
  }
});
