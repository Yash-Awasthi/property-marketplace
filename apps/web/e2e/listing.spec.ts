import { type Browser, expect, type Page, test } from "@playwright/test";
import { stateOf } from "./people";

test.use({ viewport: { width: 375, height: 740 }, hasTouch: true });

const ADDRESS = "Green House, Canal road, Tatibandh, Raipur";

const ownerPage = async (browser: Browser): Promise<Page> => {
  const context = await browser.newContext({
    storageState: stateOf("owner"),
    baseURL: process.env.E2E_URL,
    viewport: { width: 375, height: 740 },
  });
  return context.newPage();
};

/** A new person each time, so nobody else's session is ended by signing out. */
async function signInNew(page: Page, name: string) {
  const phone = `9${Math.floor(Math.random() * 1e9)
    .toString()
    .padStart(9, "0")}`;
  await page.goto("/en/sign-in?next=/en/account");
  await page.getByLabel(/mobile/i).fill(phone);
  await page.getByRole("button", { name: /code/i }).click();
  await expect(page.getByLabel(/code/i)).toBeVisible();
  const { text } = await (await page.request.get(`/v1/dev/last-text?to=${phone}`)).json();
  await page.getByLabel(/code/i).fill(/\b\d{6}\b/.exec(text)![0]);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("I am 18 or over.").check();
  await page.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL((url) => url.pathname === "/en/account");
}

async function toPlace(page: Page) {
  await page.goto("/en/list");
  for (const choice of ["Sale", "House", "Owner"])
    await page.locator("main").getByText(choice, { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Where is it?" })).toBeVisible();
}

async function choosePlace(page: Page) {
  await page.getByRole("combobox", { name: /locality or village|मोहल्ला/i }).fill("tatiband");
  await page.getByRole("option", { name: /Tatibandh/ }).click();
  await page.getByLabel("Full address").fill(ADDRESS);
  await page.getByLabel("PIN code").fill("492099");
}

/** Moves the pin off the middle of the place and says that it is right. */
async function placePin(page: Page) {
  const latitude = page.getByLabel("Latitude");
  await latitude.fill(String(Number(await latitude.inputValue()) + 0.001));
  await page.getByRole("button", { name: "The pin is on the property" }).click();
  await expect(page.getByText("The pin is placed.")).toBeVisible();
}

async function toDetails(page: Page) {
  await toPlace(page);
  await choosePlace(page);
  await placePin(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("House or building number").fill("17");
  await page.getByLabel("Street or lane").fill("Canal road");
  await page.getByLabel("Area", { exact: true }).fill("1200");
  await page.getByLabel("Bedrooms").fill("3");
}

test("a colony belongs to its place, so another place empties it", async ({ browser }) => {
  const page = await ownerPage(browser);
  await toPlace(page);
  await choosePlace(page);
  const colony = page.getByLabel("Colony, society or sector");
  await colony.fill("Green Park");
  await page.getByRole("combobox", { name: /locality or village/i }).fill("shankar nag");
  await page
    .getByRole("option", { name: /Shankar Nagar/ })
    .first()
    .click();
  await expect(colony).toHaveValue("");
  await page.context().close();
});

test("the pin has to be placed, and a refused location says why", async ({ browser }) => {
  const page = await ownerPage(browser);
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_found, failed) => failed!({ code: 1 } as GeolocationPositionError);
  });
  await toPlace(page);
  await choosePlace(page);
  const next = page.getByRole("button", { name: "Continue" });
  const confirm = page.getByRole("button", { name: "The pin is on the property" });
  await expect(next).toBeDisabled();
  await expect(confirm).toBeDisabled();

  await page.getByRole("button", { name: /use my location/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "may not see your location" })).toBeVisible();

  const latitude = page.getByLabel("Latitude");
  const middle = await latitude.inputValue();
  await latitude.fill("");
  await expect(latitude).toHaveValue("");
  await latitude.fill(String(Number(middle) + 0.001));
  await confirm.click();
  await expect(next).toBeEnabled();

  // New typing drops the chosen place, and the pin with it.
  await page.getByRole("combobox", { name: /locality or village|मोहल्ला/i }).fill("tatiban");
  await expect(next).toBeDisabled();
  await expect(latitude).toHaveCount(0);
  await page.context().close();
});

test("a wrong match does not trap the person", async ({ browser }) => {
  const page = await ownerPage(browser);
  let hidden = false;
  await page.route("**/v1/properties/match", (route) =>
    route.fulfill({
      json: hidden
        ? { result: "possible", candidates: [], hidden: 1 }
        : {
            result: "possible",
            candidates: [{ id: crypto.randomUUID(), typedAddress: "Another house", areaSqft: 1200, metres: 8 }],
            hidden: 0,
          },
    }),
  );
  await toDetails(page);
  await expect(page.getByRole("heading", { name: "Buyers will see this" })).toBeVisible();
  await page.getByLabel(/show the exact place to everybody/).check();
  const next = page.getByRole("button", { name: "Continue" });
  await next.click();
  await expect(page.getByText(/Another house/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(next).toBeVisible();
  await page.getByRole("button", { name: "Change my details" }).click();
  await expect(page.getByText(/Another house/)).toHaveCount(0);

  // Of a match that is not public, only that staff will look.
  hidden = true;
  await next.click();
  await expect(page.getByRole("heading", { name: "Our staff will look at it" })).toBeVisible();
  await expect(page.getByRole("button", { name: /This is it/ })).toHaveCount(0);
  await page.getByLabel("Area", { exact: true }).fill("1300");
  await expect(page.getByRole("heading", { name: "Our staff will look at it" })).toHaveCount(0);
  await page.context().close();
});

test("two people at one computer do not see each other's draft", async ({ page }) => {
  await signInNew(page, "First Person");
  await toDetails(page);
  const kept = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith("kept:"))
        .map(([, value]) => value as string)
        .join(),
    );
  await expect.poll(kept).toContain("Canal road");
  expect(await kept()).toContain('"at":null');

  // After a reload the pin is asked for again, and the rest is still there.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Where is it?" })).toBeVisible();
  await expect(page.getByLabel("Full address")).toHaveValue(ADDRESS);

  await page.goto("/en/account/settings");
  await page.getByRole("listitem").filter({ hasText: "This one" }).getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL((url) => url.pathname === "/en");
  expect(await kept()).toBe("");

  await signInNew(page, "Second Person");
  await page.goto("/en/list");
  await expect(page.getByRole("heading", { name: "What are you offering?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "House" })).not.toBeChecked();
});

test("the form can be filled in Hindi", async ({ browser }) => {
  const page = await ownerPage(browser);
  await page.goto("/hi/list");
  for (const choice of ["बिक्री", "मकान", "मालिक"])
    await page.locator("main").getByText(choice, { exact: true }).click();
  await page.getByRole("button", { name: "आगे बढ़ें" }).click();
  await page.getByRole("combobox", { name: /locality or village|मोहल्ला/i }).pressSequentially("टाटीबंध");
  await page.getByRole("option", { name: /टाटीबंध/ }).click();
  await page.getByLabel("पूरा पता").fill("हरा मकान, नहर रोड, टाटीबंध, रायपुर");
  await page.getByLabel("पिन कोड").fill("४९२०९९");
  await expect(page.getByLabel("पिन कोड")).toHaveValue("492099");
  await expect(page.getByRole("button", { name: "निशान संपत्ति पर है" })).toBeVisible();
  await page.context().close();
});
