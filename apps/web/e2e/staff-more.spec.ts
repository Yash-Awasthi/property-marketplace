import { expect, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, stateOf } from "./people";

test.use({ ...asksItself, storageState: stateOf("admin") });

// The staff pages beside the queues. What counts is what is read there and what a press sends.

const WHY = "Checked on the ground";
const DAY = 86_400_000;

/** The decision form that has this button, wherever on the page it stands. */
const formOf = (page: Page, button: string) => {
  const press = page.getByRole("button", { name: button, exact: true });
  const box = page
    .locator("div")
    .filter({ has: press })
    .filter({ has: page.getByLabel("Reason", { exact: true }) });
  // The smallest box around both.
  return { press, reason: box.last().getByLabel("Reason", { exact: true }) };
};

test("two spellings of a colony are joined, and a wrong name is taken out", async ({ page }) => {
  const colony = { nameHi: null, aliases: [], learned: true, cityId: id(1), cityEn: "Raipur", properties: 1 };
  const sent = await answers(page, {
    "GET /staff/areas": {
      items: [
        { ...colony, id: id(11), nameEn: "Vallabh Nagar", nameHi: "वल्लभ नगर", properties: 7 },
        { ...colony, id: id(12), nameEn: "Vallab Nagar", aliases: ["Vallabh Ngr", "Sundar Nagar"] },
        { ...colony, id: id(13), nameEn: "Shanti Nagar", cityId: id(2), cityEn: "Bilaspur" },
        { ...colony, id: id(14), nameEn: "Civil Lines", learned: false },
      ],
    },
    "GET /staff/search-misses": {
      items: [
        { said: "house near talab", rest: "talab", times: 4, last: AT, city: "Raipur" },
        { said: "xyz", rest: "xyz", times: 1, last: AT, city: null },
      ],
    },
    [`POST /staff/areas/${id(12)}/join`]: {},
    [`POST /staff/areas/${id(12)}/separate`]: {},
  });
  await page.goto("/en/staff/places");
  await expect(page.getByText("Vallabh Nagar (वल्लभ नगर), Raipur: 7 properties")).toBeVisible();
  await expect(page.getByText("“house near talab”, Raipur: 4 ×, not understood: “talab”")).toBeVisible();
  // Nothing more is said where no word was understood.
  await expect(page.getByText("“xyz”: 1 ×", { exact: true })).toBeVisible();

  const wrong = page.locator("details").filter({ hasText: "Vallab Nagar, Raipur: 1 property" });
  await wrong.locator("summary").click();
  await expect(wrong.getByText("Also written: Vallabh Ngr, Sundar Nagar")).toBeVisible();
  const same = wrong.getByLabel("Is the same colony as");
  // Only colonies of the same city.
  await expect(same.locator("option")).toHaveText(["Choose", "Vallabh Nagar", "Civil Lines"]);
  await wrong.getByLabel("Reason", { exact: true }).first().fill(WHY);
  await expect(wrong.getByRole("button", { name: "Join them" })).toBeDisabled();
  await same.selectOption({ label: "Vallabh Nagar" });
  await wrong.getByRole("button", { name: "Join them" }).click();
  await wrong.getByLabel("Is another colony").selectOption("Sundar Nagar");
  await wrong.getByLabel("Reason", { exact: true }).last().fill(WHY);
  await wrong.getByRole("button", { name: "Separate it" }).click();
  await expect
    .poll(() => sent)
    .toEqual([
      [`POST /staff/areas/${id(12)}/join`, { into: id(11), reason: WHY }],
      [`POST /staff/areas/${id(12)}/separate`, { name: "Sundar Nagar", reason: WHY }],
    ]);

  // A colony that came with the official list is not joined into another one.
  const official = page.locator("details").filter({ hasText: "Civil Lines, Raipur" });
  await official.locator("summary").click();
  await expect(official.getByRole("button", { name: "Join them" })).toHaveCount(0);
});

test.describe("the fee for listings", () => {
  const price = {
    id: id(1),
    later: false,
    activeFrom: AT,
    activeTo: null,
    cityEn: null,
    cityHi: null,
    type: null,
    intent: null,
    fromPaise: 0,
    toPaise: null,
    tiers: [{ from: 1, paise: 19_900 }],
    sponsoredPaise: 10_000,
  };
  const fee = { start: null, canBegin: true, noticeDays: 30, lowestPaise: 100, items: [price] };

  test("begins on a day far enough away, and is switched off again", async ({ page }) => {
    const sent = await answers(page, {
      "GET /staff/listing-prices": inTurn(fee, { ...fee, start: "2027-06-01T00:00:00+05:30" }, fee),
      "PUT /staff/listing-fee": {},
    });
    await page.goto("/en/staff/listing-fees");
    await expect(page.getByText("At least 30 days from now. Every seller is told at once.")).toBeVisible();
    const begin = formOf(page, "Begin on this day");
    await begin.reason.fill(WHY);
    await expect(begin.press).toBeDisabled();
    const first = page.getByLabel("First day");
    const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
    await expect(first).toHaveAttribute("min", inDays(31));
    await first.fill(inDays(40));
    await begin.press.click();
    await expect(page.getByText("From 1 Jun 2027")).toBeVisible();
    const off = formOf(page, "Switch off");
    await off.reason.fill(WHY);
    await off.press.click();
    await expect(page.getByText("Off", { exact: true })).toBeVisible();
    expect(sent).toEqual([
      ["PUT /staff/listing-fee", { startsAt: `${inDays(40)}T00:00:00+05:30`, reason: WHY }],
      ["PUT /staff/listing-fee", { startsAt: null, reason: WHY }],
    ]);
  });

  test("cannot begin without a payment company, or without a price", async ({ page }) => {
    await answers(page, {
      "GET /staff/listing-prices": inTurn({ ...fee, canBegin: false }, { ...fee, items: [] }, fee),
    });
    await page.goto("/en/staff/listing-fees");
    await expect(page.getByText("It cannot begin before a payment company is connected")).toBeVisible();
    await expect(page.getByRole("button", { name: "Begin on this day" })).toHaveCount(0);
    const fillIn = async () => {
      await page.reload();
      const begin = formOf(page, "Begin on this day");
      await begin.reason.fill(WHY);
      await page.getByLabel("First day").fill(new Date(Date.now() + 40 * DAY).toISOString().slice(0, 10));
      return begin.press;
    };
    await expect(await fillIn()).toBeDisabled();
    // The missing price alone held it back.
    await expect(await fillIn()).toBeEnabled();
  });

  test("a price says where, for what and from when it holds, and one to come is called off", async ({ page }) => {
    const exact = {
      ...price,
      id: id(2),
      later: true,
      activeFrom: "2027-06-01T00:00:00+05:30",
      cityEn: "Raipur",
      type: "flat",
      intent: "rent",
      fromPaise: 100_000_000,
      toPaise: 500_000_000,
      tiers: [
        { from: 1, paise: 0 },
        { from: 3, paise: 12_500 },
      ],
    };
    const over = { ...price, id: id(3), activeTo: "2026-07-01T00:00:00+05:30" };
    const sent = await answers(page, {
      "GET /staff/listing-prices": inTurn({ ...fee, items: [price, exact, over] }, fee),
      [`POST /staff/listing-prices/${id(2)}/end`]: {},
    });
    await page.goto("/en/staff/listing-fees");
    const rows = page.getByRole("main").getByRole("listitem");
    await expect(rows.filter({ hasText: "Raipur" })).toContainText(
      "Raipur, Flat, rent, from ₹10 lakh, below ₹50 lakh, from 1 Jun 2027",
    );
    await expect(rows.filter({ hasText: "Raipur" })).toContainText("1: ₹0; 3: ₹125; sponsored +₹100");
    // One that has ended is history.
    const ended = rows.filter({ hasText: "until 1 Jul 2026" });
    await expect(ended.getByRole("button")).toHaveCount(0);
    const later = rows.filter({ hasText: "Raipur" });
    await later.getByLabel("Reason", { exact: true }).fill(WHY);
    await later.getByRole("button", { name: "Call it off" }).click();
    await expect(later).toHaveCount(0);
    expect(sent).toEqual([[`POST /staff/listing-prices/${id(2)}/end`, { reason: WHY }]]);
  });

  test("a new price goes out in paise, and empty fields mean everywhere and any price", async ({ page }) => {
    const sent = await answers(page, {
      "GET /staff/listing-prices": fee,
      "POST /staff/listing-prices": inTurn(refusal(422, "FIELDS", "Refused.", { fields: { reason: "Say more" } }), {}),
    });
    await page.goto("/en/staff/listing-fees");
    await page.getByLabel("Kind", { exact: true }).selectOption("pg");
    await page.getByLabel("Sale or rent").selectOption("rent");
    await page.getByLabel("Below (₹)").fill("5 lakh");
    for (const row of [2, 3, 4, 5]) await page.getByLabel(`Row ${row}, from which number`).fill("");
    await page.getByLabel("Row 1, price").fill("0");
    await page.getByLabel("Extra for a sponsored one (₹)").fill("0");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save the price" }) });
    await form.getByLabel("Reason", { exact: true }).fill("Guest houses are free");
    await form.getByRole("button", { name: "Save the price" }).click();
    // What was typed stays after a refusal.
    await expect(page.getByLabel("Below (₹)")).toHaveValue("5 lakh");
    await form.getByRole("button", { name: "Save the price" }).click();
    await expect(page.getByLabel("Below (₹)")).toHaveValue("");
    const body = {
      cityId: null,
      type: "pg",
      intent: "rent",
      fromPaise: 0,
      toPaise: 50_000_000,
      tiers: [{ from: 1, paise: 0 }],
      sponsoredPaise: 0,
      reason: "Guest houses are free",
    };
    expect(sent).toEqual([
      ["POST /staff/listing-prices", body],
      ["POST /staff/listing-prices", body],
    ]);
  });
});

test("two joined properties are asked apart, and one that is apart again is not", async ({ page }) => {
  const merge = { createdAt: AT, undoneAt: null, oldAddress: "Plot 1", keptId: id(5), keptAddress: "Plot 1A" };
  const items = [
    { ...merge, id: id(1) },
    { ...merge, id: id(2), oldAddress: "Shop 9", undoneAt: AT },
  ];
  const sent = await answers(page, {
    "GET /staff/merges": inTurn({ items }, { items: [] }),
    [`POST /staff/merges/${id(1)}/undo`]: {},
  });
  await page.goto("/en/staff/joined");
  const rows = page.getByRole("main").getByRole("listitem");
  const apart = rows.filter({ hasText: "Shop 9" });
  await expect(apart).toContainText("Separated again");
  await expect(apart.getByRole("button")).toHaveCount(0);
  const joined = rows.filter({ hasText: "Plot 1A" }).first();
  await expect(joined.getByRole("link", { name: "Plot 1A" })).toHaveAttribute("href", `/en/property/${id(5)}`);
  await joined.getByLabel("Reason", { exact: true }).fill(WHY);
  await joined.getByRole("button", { name: "Ask to separate them" }).click();
  await expect(page.getByText("No properties were joined yet.")).toBeVisible();
  expect(sent).toEqual([[`POST /staff/merges/${id(1)}/undo`, { reason: WHY }]]);
});

test.describe("a person", () => {
  const person = {
    id: id(3),
    displayName: "Ravi",
    status: "restricted",
    createdAt: AT,
    roles: ["owner", "support"],
    checks: [],
    liveOffers: 2,
    upheldReports: 1,
    restrictedReason: "Two false listings",
    restrictedUntil: AT,
  };
  const action = `POST /staff/accounts/${id(3)}/action`;
  const find = async (page: Page) => {
    await page.goto("/en/staff/people");
    await page.getByLabel("Mobile number, email or account id").fill("9000000001");
    await page.getByLabel("Why you are looking (recorded)").fill("A report about him");
    await page.getByRole("button", { name: "Find", exact: true }).click();
  };

  test("under a restriction is looked at by a second person", async ({ page }) => {
    const waiting = { id: id(3), displayName: "Ravi", reason: "Two false listings", until: AT };
    const sent = await answers(page, {
      "GET /staff/restrictions": inTurn({ items: [waiting] }, { items: [waiting] }, { items: [] }),
      [action]: inTurn({}, { action: "account.suspend" }),
    });
    await page.goto("/en/staff/people");
    const row = page.getByRole("main").getByRole("listitem").filter({ hasText: "Two false listings" });
    await row.getByLabel("What you found").fill(WHY);
    await row.getByRole("button", { name: "Keep the restriction" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await row.getByLabel("What you found").fill(WHY);
    await row.getByRole("button", { name: "Lift the restriction" }).click();
    await expect(page.getByText(/^Sent\. An administrator/)).toBeVisible();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([
      [action, { action: "restrict", reason: WHY }],
      [action, { action: "restore", reason: WHY }],
    ]);
  });

  test("is shown with what is known, and only what fits the state can be done", async ({ page }) => {
    const sent = await answers(page, {
      "GET /staff/restrictions": { items: [] },
      "POST /staff/accounts/find": inTurn(
        person,
        { ...person, restrictedUntil: null },
        { ...person, status: "suspended" },
        refusal(404, "NOT_FOUND", "Nobody has this number."),
      ),
      [`GET /staff/accounts/${id(3)}/payments`]: { items: [] },
      "POST /staff/passkey-resets": {},
    });
    await find(page);
    for (const text of ["Two false listings", "Support"]) await expect(page.getByRole("main")).toContainText(text);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await expect(button("Keep the restriction")).toBeVisible();
    await expect(button("Restrict")).toHaveCount(0);
    await expect(button("Give Support")).toHaveCount(0);
    await page.getByLabel("Reason for the reset").fill("The phone is lost");
    await button("Ask to reset the passkeys").click();
    await expect(page.getByText(/^Sent\. An administrator/)).toBeVisible();
    // A second person has looked, so there is nothing to keep.
    await button("Find").click();
    await expect(button("Keep the restriction")).toHaveCount(0);
    await expect(button("Lift the restriction")).toBeVisible();
    await button("Find").click();
    await expect(button("Ask to lift the ban")).toBeVisible();
    await expect(button("Ask for a ban")).toHaveCount(0);
    // Whoever was found before does not stand under a search that fails.
    await button("Find").click();
    await expect(page.getByText("Nobody has this number.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ravi" })).toHaveCount(0);
    expect(sent.filter(([name]) => name.includes("passkey"))).toEqual([
      ["POST /staff/passkey-resets", { accountId: id(3), reason: "The phone is lost" }],
    ]);
  });

  test("gets back all that is left of a payment", async ({ page }) => {
    const payment = { id: id(8), amountPaise: 50_000, refundedPaise: 0, status: "paid", createdAt: AT };
    const sent = await answers(page, {
      "GET /staff/restrictions": { items: [] },
      "POST /staff/accounts/find": person,
      [`GET /staff/accounts/${id(3)}/payments`]: inTurn(
        {
          items: [
            { ...payment, refundedPaise: 20_000 },
            { ...payment, id: id(9), amountPaise: 9_900, status: "failed" },
          ],
        },
        { items: [{ ...payment, refundedPaise: 50_000 }] },
      ),
      [`POST /staff/payments/${id(8)}/refund`]: {},
    });
    await find(page);
    const rows = page.getByRole("main").getByRole("listitem");
    await expect(rows.filter({ hasText: "₹99" }).getByRole("button")).toHaveCount(0);
    const paid = rows.filter({ hasText: "₹500" });
    await expect(paid).toContainText("returned ₹200");
    await paid.getByLabel("Reason", { exact: true }).fill(WHY);
    await paid.getByRole("button", { name: "Return all that is left" }).click();
    await expect(paid).toContainText("returned ₹500");
    await expect(paid.getByRole("button")).toHaveCount(0);
    expect(sent.at(-1)).toEqual([`POST /staff/payments/${id(8)}/refund`, { amountPaise: 30_000, reason: WHY }]);
  });
});

test.describe("a land record", () => {
  const property = id(7);

  test("is typed in line by line", async ({ page }) => {
    const path = `POST /staff/properties/${property}/land-record`;
    const sent = await answers(page, { "GET /features": {}, [path]: {} });
    await page.goto("/en/staff/land-record");
    const save = page.getByRole("button", { name: "Save the record" });
    await page.getByLabel("Address of the property page").fill("https://site.example/en/property/none");
    await page.getByLabel("Source").fill("Bhuiyan, B-1");
    await page.getByLabel("Facts, one on each line").fill("Khasra: 48/1\n\nno fact\nSeen: 10:30\nArea :");
    await expect(save).toBeDisabled();
    await page
      .getByLabel("Address of the property page")
      .fill(`https://site.example/en/property/plot-in-raipur-${property}?x`);
    await expect(page.getByRole("button", { name: "Ask the source by khasra" })).toHaveCount(0);
    await save.click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Source")).toHaveValue("");
    expect(sent).toEqual([[path, { source: "Bhuiyan, B-1", record: { Khasra: "48/1", Seen: "10:30" } }]]);
  });

  test("is asked from its source where one is connected", async ({ page }) => {
    const path = `POST /staff/properties/${property}/land-record/ask`;
    const sent = await answers(page, {
      "GET /features": { landRecords: true },
      [path]: inTurn(
        { outcome: "down" },
        { outcome: "none" },
        { outcome: "saved", records: 1, differences: {} },
        { outcome: "saved", records: 1, differences: { areaSqft: {} } },
      ),
    });
    await page.goto("/en/staff/land-record");
    await page.getByLabel("Address of the property page").fill(property);
    const said = [
      "The source does not answer. Try later, or type the record.",
      "The source has no record of this number.",
      "Saved. It agrees with the listing.",
      "Saved. Something differs; it is in the list of cases.",
    ];
    for (const [turn, text] of said.entries()) {
      await page.getByRole("button", { name: turn ? "Ask by ULPIN" : "Ask the source by khasra" }).click();
      await expect(page.getByText(text)).toBeVisible();
    }
    expect(sent.map(([, body]) => body)).toEqual([{ by: "khasra" }, { by: "ulpin" }, { by: "ulpin" }, { by: "ulpin" }]);
  });

  test("that differs shows both sides, and is put away by who looked", async ({ page }) => {
    const row = {
      caseId: id(50),
      id: id(1),
      since: AT,
      claimedBy: null,
      typedAddress: "Plot 7, Tatibandh",
      source: "Bhuiyan",
      recordedOn: "2025-11-02",
      differences: {
        area: { record: 1200, listing: 1500 },
        landUse: { record: "agricultural", listing: "residential" },
        records: 2,
        old: "2019-04-01",
      },
    };
    const queue = "/staff/queues/land-records";
    const sent = await answers(page, {
      "GET /staff/queues": { items: [{ name: "land-records", waiting: 1 }] },
      [`GET ${queue}`]: inTurn({ items: [row], next: null }, { items: [], next: null }),
      [`POST /staff/land-records/${id(1)}`]: {},
    });
    await page.goto("/en/staff/land-records");
    for (const text of [
      "Source: Bhuiyan, dated 2 Nov 2025, taken on 15 Jan 2026",
      "Record: 1,200 sq ft. Listing: 1,500 sq ft.",
      "Record: Farming. Listing: Homes.",
      "1 Apr 2019",
    ]) {
      await expect(page.getByText(text)).toBeVisible();
    }
    await page.getByLabel("Reason", { exact: true }).fill(WHY);
    await page.getByRole("button", { name: "I have looked at it" }).click();
    await expect(page.getByText("Nothing is waiting here.")).toBeVisible();
    expect(sent).toEqual([[`POST /staff/land-records/${id(1)}`, { reason: WHY }]]);
  });
});
