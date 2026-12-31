import { expect, type Page, test } from "@playwright/test";
import { AT, answers, id, inTurn, refusal } from "./answers";
import { asksItself, close, go, list, newPerson, stateOf } from "./people";

const offerOf = async (page: Page, path: string) =>
  (await page.request.get(`/v1/offers/${path.split("/").at(-1)}`)).json();

test("the address, size and boundary of a plot are changed until its page is public", async ({ browser }) => {
  test.setTimeout(180_000);
  const person = await newPerson(browser, "मालिक", { slow: false });
  const { page } = person;
  const { offerPath } = await list(page, "plot", "मालिक");
  const before = await offerOf(page, offerPath);
  expect(before.boundaryGeojson.coordinates[0]).toHaveLength(5);
  await go(page, offerPath.replace("/hi/", "/en/"));

  const part = page.locator("#property");
  const open = part.getByRole("button", { name: "Change the address or place" });
  const save = part.getByRole("button", { name: "Save the address and place" });
  await open.click();
  // Nothing was changed yet, so there is nothing to save.
  await expect(save).toBeDisabled();
  await part.getByLabel("PIN code").fill("49209");
  await expect(part.getByText("A PIN code has six digits")).toBeVisible();
  await expect(save).toBeDisabled();
  // A phone in Hindi may type its own digits.
  await part.getByLabel("PIN code").fill("४९२००१");
  await expect(part.getByLabel("PIN code")).toHaveValue("492001");
  await part.getByLabel("Full address").fill("Plot 7");
  await expect(part.getByText("Write the full address")).toBeVisible();
  const address = `Plot 7, Canal road, Tatibandh ${Date.now()}`;
  await part.getByLabel("Full address").fill(` ${address} `);
  await part.getByLabel("Area").fill("none");
  await expect(part.getByText("Write the area as a number")).toBeVisible();
  await part.getByLabel("Area").fill("1,500.5");
  await part.getByLabel("Unit").selectOption("sqyd");

  await part.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(part.getByText("3 corners", { exact: true })).toBeVisible();
  await expect(save).toBeEnabled();
  await part.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(part.getByText("A boundary needs three corners.")).toBeVisible();
  await expect(save).toBeDisabled();
  await part.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(part.getByText("0 corners", { exact: true })).toBeVisible();
  await save.click();
  await expect(save).toHaveCount(0);

  const after = await offerOf(page, offerPath);
  expect(after).toMatchObject({
    typedAddress: address,
    pinCode: "492001",
    details: { area: { value: 1500.5, unit: "sqyd" } },
    boundaryGeojson: null,
  });
  // 1,500.5 square yards of nine square feet each
  expect(Math.round(after.areaSqft)).toBe(13_505);
  expect(after.version).toBeGreaterThan(before.version);

  // A second tab with the older version must not write over the new one.
  await open.click();
  await part.getByLabel("PIN code").fill("492099");
  const stale = await page.evaluate(
    async ([path, version]) => {
      const answer = await fetch(path!, {
        method: "PATCH",
        headers: { "content-type": "application/json", "if-match": `"${version}"` },
        body: JSON.stringify({ pinCode: "492010" }),
      });
      return answer.status;
    },
    [`/v1/offers/${before.id}/property`, String(before.version)],
  );
  expect(stale).toBe(409);
  expect((await offerOf(page, offerPath)).pinCode).toBe("492001");
  await close(person);
});

test.describe("an offer in another state", () => {
  test.use({ ...asksItself, storageState: stateOf("owner") });

  /** One of the owner's offers, as it would come with these changes. */
  async function changed(page: Page, some: object) {
    const { items } = await (await page.request.get("/v1/me/offers")).json();
    const real = items.find((item: { status: string; type: string }) => item.status === "live" && item.type === "home");
    return { ...(await (await page.request.get(`/v1/offers/${real.id}`)).json()), ...some };
  }

  test("a place close to another one is saved only after the seller says that it is different", async ({ page }) => {
    const offer = await changed(page, { status: "draft", publishedAt: null });
    const path = `/offers/${offer.id}/property`;
    const candidates = [{ id: id(3), typedAddress: "House 9", areaSqft: 1200, metres: 8 }];
    const sent = await answers(page, {
      [`GET /offers/${offer.id}`]: offer,
      [`PATCH ${path}`]: inTurn(refusal(409, "POSSIBLE_MATCH", "Close to another.", { candidates }), {
        ...offer,
        bedrooms: 5,
      }),
    });
    await page.goto(`/en/account/offers/${offer.id}`);
    const part = page.locator("#property");
    await part.getByRole("button", { name: "Change the address or place" }).click();
    await part.getByLabel("Bedrooms").fill("5");
    await part.getByRole("button", { name: "Save the address and place" }).click();
    await expect(part.getByText("House 9, 1,200 sq ft, 8 m away")).toBeVisible();
    await part.getByRole("button", { name: "Mine is a different place: save" }).click();
    await expect(part.getByRole("button", { name: "Save the address and place" })).toHaveCount(0);
    expect(sent).toEqual([
      [`PATCH ${path}`, { bedrooms: 5, different: false }],
      [`PATCH ${path}`, { bedrooms: 5, different: true }],
    ]);
  });

  test("with a second seller on the page a correction is asked for instead", async ({ page }) => {
    const offer = await changed(page, { status: "draft", publishedAt: null });
    await answers(page, {
      [`GET /offers/${offer.id}`]: offer,
      [`PATCH /offers/${offer.id}/property`]: refusal(409, "WRONG_STEP", "Not now."),
    });
    await page.goto(`/en/account/offers/${offer.id}`);
    const part = page.locator("#property");
    await part.getByRole("button", { name: "Change the address or place" }).click();
    await part.getByLabel("Bedrooms").fill("5");
    await part.getByRole("button", { name: "Save the address and place" }).click();
    await expect(part.getByText("Another seller shares this page, so ask for a correction instead.")).toBeVisible();
    await expect(part.getByLabel("Bedrooms")).toHaveValue("5");
  });

  test("a removed offer says why and is appealed once", async ({ page }) => {
    const offer = await changed(page, { status: "removed", closedReason: "fraud" });
    const path = `/offers/${offer.id}/appeal`;
    const sent = await answers(page, {
      [`GET /offers/${offer.id}`]: offer,
      [`POST ${path}`]: inTurn(refusal(409, "WRONG_STEP", "You have appealed already."), { number: 88 }),
    });
    await page.goto(`/en/account/offers/${offer.id}`);
    await expect(page.getByText("Our staff removed this offer.")).toBeVisible();
    const words = page.getByLabel("Why should we change this?");
    await words.fill("Too short");
    await page.getByRole("button", { name: "Appeal", exact: true }).click();
    // The form itself asks for at least ten letters.
    expect(sent).toEqual([]);
    await words.fill("The photos are my own.");
    await page.getByRole("button", { name: "Appeal", exact: true }).click();
    await expect(page.getByText("You have appealed already.")).toBeVisible();
    await expect(words).toHaveValue("The photos are my own.");
    await page.getByRole("button", { name: "Appeal", exact: true }).click();
    await expect(page.getByText("A different reviewer will decide your appeal.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Follow it: 88" })).toHaveAttribute("href", "/en/account/reports/88");
    await expect(words).toHaveCount(0);
  });

  test("a listing of an office is handed over by who leads it or has it, and by nobody else", async ({ page }) => {
    const offer = await changed(page, { organisationId: id(1), sellerName: "Ravi" });
    const colleague = (n: number, some: object = {}) => ({
      id: id(n),
      name: `Person ${n}`,
      role: "member",
      mayList: true,
      mayChat: true,
      checked: true,
      ...some,
    });
    const members = [
      colleague(2),
      colleague(3, { mayChat: false }),
      colleague(4, { checked: false }),
      colleague(5, { role: "manager", mayList: false }),
      colleague(6, { id: offer.sellerId }),
    ];
    const office = (role: string) => ({ office: { name: "Sagar Homes" }, me: { id: id(9), role }, members });
    const path = `/offers/${offer.id}/hand-over`;
    const sent = await answers(page, {
      [`GET /offers/${offer.id}`]: inTurn(offer, { ...offer, sellerName: "Person 5" }),
      "GET /office": office("manager"),
      [`POST ${path}`]: {},
    });
    await page.goto(`/en/account/offers/${offer.id}`);
    await expect(page.getByText("Ravi is responsible for this listing and its chats.")).toBeVisible();
    // Only a checked person who may work with listings and chats can answer for it.
    await expect(page.getByLabel("Hand over to").locator("option")).toHaveText([
      "Choose a colleague",
      "Person 2",
      "Person 5",
    ]);
    await expect(page.getByRole("button", { name: "Hand over", exact: true })).toBeDisabled();
    await page.getByLabel("Hand over to").selectOption({ label: "Person 5" });
    await page.getByRole("button", { name: "Hand over", exact: true }).click();
    await expect(page.getByText("Person 5 is responsible for this listing and its chats.")).toBeVisible();
    expect(sent).toEqual([[`POST ${path}`, { to: id(5) }]]);

    await page.unrouteAll();
    await answers(page, { [`GET /offers/${offer.id}`]: offer, "GET /office": office("member") });
    await page.reload();
    await expect(page.getByText("Ravi is responsible for this listing and its chats.")).toBeVisible();
    await expect(page.getByLabel("Hand over to")).toHaveCount(0);
  });

  test("a decision of staff on a hidden offer can be appealed", async ({ page }) => {
    const offer = await changed(page, { status: "removed", closedReason: "copied", closedAt: AT });
    await answers(page, {
      [`GET /offers/${offer.id}`]: offer,
      [`POST /offers/${offer.id}/appeal`]: refusal(400, "BAD_REQUEST", "Check the marked fields.", {
        fields: { reason: "Say more." },
      }),
    });
    await page.goto(`/en/account/offers/${offer.id}`);
    await page.getByLabel("Why should we change this?").fill("Long enough words");
    await page.getByRole("button", { name: "Appeal", exact: true }).click();
    await expect(page.getByLabel("Why should we change this?")).toHaveAttribute("aria-invalid", "true");
  });
});
