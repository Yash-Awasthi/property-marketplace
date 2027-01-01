import { afterAll, beforeAll, expect, test } from "vitest";
import { measurePrices } from "../../src/clock/prices.ts";
import { rebuildSearch } from "../../src/clock.ts";
import { filtersOff, switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const TWO = { sharing: 2, pricePaise: 600_000, depositPaise: 600_000, freeBeds: 3 };
const ONE = { sharing: 1, pricePaise: 900_000, depositPaise: 900_000, freeBeds: 1 };
let house = 0;

const property = async (details: object = { meals: "two", laundry: true, closesAt: "22:30" }) => ({
  ...(await make.home()),
  type: "pg",
  bedrooms: undefined,
  identity: { house: `PG ${++house}`, street: "Hostel Lane", building: "Sunrise" },
  details,
});

const draft = async (who: Client, sellerRole = "owner", details?: object) =>
  who.post("/offers", { publicPlace: "1", intent: "rent", sellerRole, property: await property(details) });

/** A public house with these rooms. */
async function open(name: string, rooms: object[] = [TWO, ONE], details?: object) {
  const seller = await t.signIn(name);
  const { id, propertyId } = (await draft(seller, "owner", details)).body;
  expect((await seller.put(`/offers/${id}/rooms`, { rooms })).status).toBe(200);
  const { version } = (await seller.get(`/offers/${id}`)).body;
  await seller.patch(`/offers/${id}`, { noticePeriodDays: 30, tribalLand: "no" }, { "if-match": `"${version}"` });
  await make.verify(seller);
  for (let i = 0; i < 3; i++) await make.photo(seller, id);
  await make.decidePaper((await make.paper(seller, id)).id);
  const sent = await seller.post(`/offers/${id}/submit`);
  expect(sent.body.missing).toEqual([]);
  expect(await make.statusOf(id)).toBe("live");
  await rebuildSearch(make.worker);
  return { seller, id, propertyId };
}

const search = async (query: Record<string, string>) =>
  (await t.client().get(`/search?${new URLSearchParams(query).toString()}`)).body.items as {
    id: string;
    low: number;
  }[];
const found = async (query: Record<string, string>, id: string) => (await search(query)).some((item) => item.id === id);

test("a house shows its cheapest free bed, and leaves the search when it is full", async () => {
  const { seller, id, propertyId } = await open("House");
  const [card] = (await search({ intent: "rent", type: "pg" })).filter((item) => item.id === propertyId);
  expect(card!.low).toBe(TWO.pricePaise);
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.sellers[0].rooms).toEqual([ONE, TWO]);
  expect(page.details).toMatchObject({ meals: "two", laundry: true, closesAt: "22:30" });

  // The cheaper kind is taken, so the price is that of the other one.
  const next = await seller.put(`/offers/${id}/rooms`, { rooms: [{ ...TWO, freeBeds: 0 }, ONE] });
  expect(next.body.pricePaise).toBe(ONE.pricePaise);
  const full = [TWO, ONE].map((room) => ({ ...room, freeBeds: 0 }));
  expect((await seller.put(`/offers/${id}/rooms`, { rooms: full })).body).toMatchObject({
    status: "paused",
    closedReason: "full",
  });
  await rebuildSearch(make.worker);
  expect(await found({ intent: "rent", type: "pg" }, propertyId)).toBe(false);
  // To say that it is available does not make a bed free.
  await seller.post(`/offers/${id}/confirm-availability`);
  expect(await make.statusOf(id)).toBe("paused");

  expect((await seller.put(`/offers/${id}/rooms`, { rooms: [TWO] })).body.status).toBe("live");
  await rebuildSearch(make.worker);
  expect(await found({ intent: "rent", type: "pg" }, propertyId)).toBe(true);
});

test("a house is not among flats, nor in a search without a type", async () => {
  const { propertyId } = await open("Apart");
  expect(await found({ intent: "rent", type: "flat" }, propertyId)).toBe(false);
  expect(await found({ intent: "rent" }, propertyId)).toBe(false);
  await measurePrices(make.worker);
  const { rows } = await t.owner.query("select 1 from locality_price where type = 'pg'");
  expect(rows).toHaveLength(0);
});

test("people filter by who shares a room and by meals, and only a free bed counts", async () => {
  const { propertyId } = await open("Filters", [
    { ...TWO, freeBeds: 0 },
    { ...ONE, sharing: 4 },
  ]);
  const has = (more: Record<string, string>) => found({ intent: "rent", type: "pg", ...more }, propertyId);
  expect(await has({ sharing: "3" })).toBe(true);
  expect(await has({ sharing: "2" })).toBe(false);
  expect(await has({ meals: "1" })).toBe(true);
  const plain = await open("No meals", [TWO], { meals: "none" });
  expect(await found({ intent: "rent", type: "pg", meals: "1" }, plain.propertyId)).toBe(false);

  const counts = async (type: string) =>
    (await t.client().get(`/search/facets?intent=rent&type=${type}`)).body.counts as Record<string, object>;
  expect(await counts("pg")).toMatchObject({ sharing: { 3: 1 } });
  expect(await counts("flat")).not.toHaveProperty("sharing");
});

test("who a house is for is asked, kept and searched only with the switch", async () => {
  const seller = await t.signIn("For whom");
  switches.pgForWhom = false;
  filtersOff.add("forWhom");
  try {
    const refused = await draft(seller, "owner", { forWhom: "women" });
    expect(refused.body.problems["property.details.forWhom"].code).toBe("wrong_choice");
    expect((await t.client().get("/search/facets?intent=rent&type=pg")).body.counts).not.toHaveProperty("forWhom");
  } finally {
    switches.pgForWhom = true;
    filtersOff.delete("forWhom");
  }
  {
    const { propertyId } = await open("Women", [TWO], { forWhom: "women" });
    expect(await found({ intent: "rent", type: "pg", forWhom: "women" }, propertyId)).toBe(true);
    expect(await found({ intent: "rent", type: "pg", forWhom: "men" }, propertyId)).toBe(false);
    const home = await seller.post("/offers", {
      publicPlace: "1",
      intent: "rent",
      sellerRole: "owner",
      property: { ...(await make.home()), details: { forWhom: "women" } },
    });
    expect(home.status).toBe(400);
  }
});

test("a house is to let, by its owner or an operator whose lease names its last day", async () => {
  const operator = await t.signIn("Operator");
  const place = await property();
  const start = (more: object) => operator.post("/offers", { publicPlace: "1", property: place, ...more });
  expect((await start({ intent: "sale", sellerRole: "owner" })).body.problems.intent.code).toBe("wrong_choice");
  expect((await start({ intent: "rent", sellerRole: "broker" })).body.problems.sellerRole.code).toBe("wrong_choice");
  const made = await start({ intent: "rent", sellerRole: "representative" });
  expect(made.status).toBe(201);
  const { id } = made.body;
  expect(made.status && (await operator.get(`/offers/${id}`)).body.missing).toContain("rooms");

  const [reviewer] = await make.reviewers();
  await make.paper(operator, id, "lease");
  const { rows } = await t.owner.query("select id, document_id from authority where offer_id = $1", [id]);
  const decide = (more: object) =>
    reviewer!.post(`/staff/authority/${rows[0].id}/decision`, {
      result: "passed",
      reason: "Lease read",
      documentId: rows[0].document_id,
      ...more,
    });
  expect((await decide({})).body.problems.expiresOn.code).toBe("needed");
  expect((await decide({ expiresOn: "2099-12-31" })).status).toBe(200);
});

test("the price stands on the rooms, each room keeps the law, and a bed is no deal", async () => {
  const { seller, id } = await open("Rules");
  const patch = async (body: object) => {
    const { version } = (await seller.get(`/offers/${id}`)).body;
    return seller.patch(`/offers/${id}`, body, { "if-match": `"${version}"` });
  };
  expect((await patch({ pricePaise: 100_000 })).body.problems.pricePaise.code).toBe("wrong");
  expect((await patch({ description: "Quiet house near the college" })).status).toBe(200);
  const dear = await seller.put(`/offers/${id}/rooms`, { rooms: [TWO, { ...ONE, depositPaise: 90_000_000 }] });
  expect(dear.body.code).toBe("DEPOSIT_TOO_HIGH");
  expect((await seller.put(`/offers/${id}/rooms`, { rooms: [TWO, TWO] })).status).toBe(400);
  expect((await seller.put(`/offers/${id}/rooms`, { rooms: [] })).status).toBe(400);
  const stranger = await t.signIn("Stranger to the house");
  expect((await stranger.put(`/offers/${id}/rooms`, { rooms: [TWO] })).status).toBe(404);
  expect((await seller.post(`/offers/${id}/close`, { reason: "let" })).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/offers/${id}/close`, { reason: "withdrawn" })).status).toBe(200);

  const flat = await make.live(seller, { intent: "rent" });
  expect((await seller.put(`/offers/${flat.offerId}/rooms`, { rooms: [TWO] })).body.code).toBe("WRONG_STEP");
});

test("the house beside the building of its owner has a page of its own", async () => {
  const owner = await t.signIn("Both ways");
  const place = await property();
  const pg = await owner.post("/offers", { publicPlace: "1", intent: "rent", sellerRole: "owner", property: place });
  const { details: _, ...same } = place;
  const sale = await owner.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: { ...same, type: "building" },
  });
  expect(sale.status).toBe(201);
  expect(sale.body.propertyId).not.toBe(pg.body.propertyId);
});

test("words ask for a house to let", async () => {
  const read = async (q: string) =>
    (await t.client().get(`/search/words?${new URLSearchParams({ q }).toString()}`)).body.filters;
  expect(await read("pg for girls under 8000")).toMatchObject({ type: "pg", intent: "rent", maxPrice: "800000" });
  expect(await read("लड़कों के लिए पीजी")).toMatchObject({ type: "pg", intent: "rent" });
  expect(await read("pg for girls")).not.toHaveProperty("words");
});
