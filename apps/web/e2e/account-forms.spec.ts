import { expect, type Page, test } from "@playwright/test";
import { asksItself, stateOf } from "./people";

test.use(asksItself);

// The server is answered for here, because these states take many steps or a fault to reach.

test.use({ storageState: stateOf("buyer") });

const ID = "00000000-0000-4000-8000-000000000001";

const paths = (page: Page, replies: Record<string, unknown>) =>
  page.route(
    (url) => url.pathname.startsWith("/v1/") && url.pathname.slice(3) in replies,
    (route) => route.fulfill({ json: replies[new URL(route.request().url()).pathname.slice(3)] }),
  );

const OFFER = {
  id: ID,
  propertyId: ID,
  sellerId: ID,
  intent: "rent",
  sellerRole: "owner",
  status: "draft",
  version: 1,
  type: "pg",
  typedAddress: "House 1",
  areaSqft: 900,
  propertyStatus: "open",
  description: "",
  details: {},
  pricePaise: null,
  depositPaise: null,
  maintenancePaise: null,
  brokeragePaise: 0,
  availableFrom: null,
  noticePeriodDays: null,
  lockInMonths: null,
  yearlyIncreasePercent: null,
  tribalLand: null,
  staffHold: null,
  closedReason: null,
  availabilityConfirmedAt: null,
  latitude: 21.25,
  longitude: 81.63,
  exactPlace: false,
  checks: [],
  media: [],
  authority: [] as object[],
  checklist: [],
  rooms: [],
  missing: [],
  nearlyThere: [],
};

test("an advert whose picture does not arrive is ended, so that the next try leaves one", async ({ page }) => {
  const place = (id: string, district: string, latitude: number) => ({
    id,
    kind: "locality",
    nameEn: "Civil Lines",
    nameHi: null,
    district,
    districtHi: null,
    latitude,
    longitude: 81.6,
  });
  await paths(page, {
    "/me/business": {
      open: true,
      prices: { viewPaise: 50, clickPaise: 500 },
      mostAreas: 5,
      mostKm: 50,
      videoSeconds: 30,
      videoBytes: 50_000_000,
      business: {
        id: ID,
        name: "Paint Shop",
        category: "painter",
        about: "We paint homes.",
        state: "approved",
        website: null,
        phone: null,
        latitude: null,
        longitude: null,
        reason: null,
      },
    },
    "/campaigns": { open: true, items: [] },
    "/localities": { items: [place("a", "Raipur", 21.24), place("b", "Bilaspur", 22.08)] },
    "/me/business/estimate": { views: 3 },
    "/me/business/adverts": { id: ID },
  });
  const ended: unknown[] = [];
  await page.route(`**/v1/campaigns/${ID}`, (route) => {
    ended.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.route("**/v1/me/business/adverts/*/picture", (route) =>
    route.fulfill({ status: 500, json: { code: "BROKEN", message: "It broke." } }),
  );
  await page.goto("/en/account/business");
  await page.getByLabel("Headline").fill("Walls in two days");
  await page.getByLabel("One sentence").fill("We paint and clean up.");
  // Two cities have a place of this name.
  for (const city of ["Raipur", "Bilaspur"]) {
    await page.getByRole("combobox", { name: "Locality or village" }).fill("civil");
    await page.getByRole("option", { name: new RegExp(city) }).click();
  }
  await expect(page.getByText("Civil Lines: 3 km around")).toBeVisible();
  await expect(page.getByText("Civil Lines 2: 3 km around")).toBeVisible();
  await page.getByLabel("Budget (₹), at least 100").fill("500");
  await page.getByLabel("From", { exact: true }).fill("2030-01-01");
  await page.getByLabel("To", { exact: true }).fill("2030-01-20");
  await page
    .getByLabel("Picture, if you want")
    .setInputFiles({ name: "shop.png", mimeType: "image/png", buffer: Buffer.from("png") });
  await page.getByRole("button", { name: "Save the advert" }).click();
  await expect(page.getByText("It broke.")).toBeVisible();
  expect(ended).toEqual([{ status: "ended" }]);
  await expect(page.getByLabel("Headline")).toHaveValue("Walls in two days");
});

test("the kind of a room can be changed with the keyboard", async ({ page }) => {
  await paths(page, { [`/offers/${ID}`]: OFFER });
  await page.goto(`/en/account/offers/${ID}`, { waitUntil: "networkidle" });
  const people = page.getByLabel("People in one room");
  await people.focus();
  await page.keyboard.press("3");
  await expect(people).toHaveValue("3");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("SELECT");
});

test("a broker is asked for one yes of the owner, not for two", async ({ page }) => {
  const letter = page.getByText("The owner has no phone and no email");
  const yes = { id: ID, kind: "owner_consent", result: "passed", note: null, revokedAt: null };
  const broker = { ...OFFER, type: "home", intent: "sale", sellerRole: "broker" };
  const show = async (authority: object[]) => {
    await paths(page, { [`/offers/${ID}`]: { ...broker, authority } });
    await page.goto(`/en/account/offers/${ID}`);
    await expect(page.getByRole("heading", { name: "Price and terms" })).toBeVisible();
  };
  await show([]);
  await expect(letter).toBeVisible();
  await show([{ ...yes, result: "pending" }]);
  await expect(letter).toBeVisible();
  await show([{ ...yes, expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }]);
  await expect(letter).toHaveCount(0);
  await show([{ ...yes, expiresAt: new Date(Date.now() + 9 * 86_400_000).toISOString() }]);
  await expect(letter).toBeVisible();
});
