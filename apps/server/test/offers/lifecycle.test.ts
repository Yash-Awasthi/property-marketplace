import { afterAll, beforeAll, expect, test } from "vitest";
import { closeUnansweredSales } from "../../src/clock.ts";
import { startTest, type Test } from "../help.ts";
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

test("an edit made on an old copy is refused", async () => {
  const seller = await t.signIn("Two tabs");
  const { offerId } = await make.live(seller);
  const { version } = (await seller.get(`/offers/${offerId}`)).body;
  const match = { "if-match": `"${version}"` };
  expect((await seller.patch(`/offers/${offerId}`, { pricePaise: 44_00_000_00 }, match)).status).toBe(200);
  const old = await seller.patch(`/offers/${offerId}`, { pricePaise: 43_00_000_00 }, match);
  expect(old).toMatchObject({ status: 409, body: { code: "CHANGED" } });
  const { prices } = (
    await t.client().get(`/properties/${(await seller.get(`/offers/${offerId}`)).body.propertyId}/history`)
  ).body;
  expect(prices.at(-1).pricePaise).toBe(44_00_000_00);
});

type Seller = Awaited<ReturnType<Test["signIn"]>>;

async function edit(who: Seller, offerId: string, body: object, path = "") {
  const { version } = (await who.get(`/offers/${offerId}`)).body;
  return who.patch(`/offers/${offerId}${path}`, body, { "if-match": `"${version}"` });
}
const setStatus = (offerId: string, status: string) =>
  t.owner.query("update offer set status = $2 where id = $1", [offerId, status]);
const draft = async (who: Seller, property?: object) =>
  (
    await who.post("/offers", {
      publicPlace: "1",
      intent: "sale",
      sellerRole: "owner",
      property: property ?? (await make.home()),
      terms: make.SALE,
    })
  ).body as { id: string; propertyId: string };

test("an edit without the version it was made on is refused", async () => {
  const seller = await t.signIn("No version");
  const { id } = await draft(seller);
  for (const path of [`/offers/${id}`, `/offers/${id}/property`]) {
    expect(await seller.patch(path, {})).toMatchObject({ status: 428, body: { code: "VERSION_NEEDED" } });
  }
});

test("the price can be cleared in a draft and in no later state", async () => {
  const seller = await t.signIn("Clears");
  const { id } = await draft(seller);
  expect((await edit(seller, id, { pricePaise: null })).status).toBe(200);

  const { offerId } = await make.live(seller);
  for (const status of ["live", "paused", "checking"]) {
    await setStatus(offerId, status);
    for (const [body, field] of [
      [{ pricePaise: null }, "pricePaise"],
      [{ tribalLand: null }, "tribalLand"],
    ] as const) {
      const refused = await edit(seller, offerId, body);
      expect(refused).toMatchObject({ status: 422, body: { code: "PRICE_NEEDED" } });
      expect(refused.body.problems[field].code).toBe("needed");
    }
    // A term that only a rent needs may be empty on a sale.
    expect((await edit(seller, offerId, { depositPaise: null })).status).toBe(200);
  }
});

test("a rent keeps every term it needs", async () => {
  const seller = await t.signIn("Lets");
  const { offerId } = await make.live(seller, { intent: "rent" });
  const refused = await edit(seller, offerId, { depositPaise: null, noticePeriodDays: null });
  expect(refused.body.missing).toEqual(["deposit", "notice_period"]);
  expect((await seller.get(`/offers/${offerId}`)).body).toMatchObject({ status: "live", noticePeriodDays: 30 });
});

test("a draft without the yes to a public place cannot be sent", async () => {
  const seller = await t.signIn("Old draft");
  const { id } = await draft(seller);
  await t.owner.query("update offer set public_place_agreed_at = null, public_place_text = null where id = $1", [id]);
  expect((await seller.post(`/offers/${id}/submit`)).body.missing).toContain("public_place");
});

test("the only seller of an unpublished property may correct its address, pin and area", async () => {
  const seller = await t.signIn("Corrects");
  const home = await make.home();
  const { id, propertyId } = await draft(seller, home);
  const changed = await edit(
    seller,
    id,
    {
      typedAddress: "Lane 7, Shankar Nagar, Raipur",
      latitude: home.latitude + 0.0002,
      area: { value: 1500, unit: "sqft" },
      different: true,
    },
    "/property",
  );
  expect(changed.status).toBe(200);
  expect(changed.body).toMatchObject({ typedAddress: "Lane 7, Shankar Nagar, Raipur", areaSqft: 1500 });
  const { rows } = await t.owner.query(
    "select facts ->> 'typedAddress' as address from property_submission where property_id = $1",
    [propertyId],
  );
  expect(rows[0].address).toBe("Lane 7, Shankar Nagar, Raipur");

  const wrong = await edit(seller, id, { pinCode: "12" }, "/property");
  expect(wrong.body.problems.pinCode.code).toBe("pin_code");
  const far = await edit(seller, id, { latitude: home.latitude + 2 }, "/property");
  expect(far.body.code).toBe("PIN_FAR");
});

test("the boundary of a new listing is checked in the same way on a change", async () => {
  const seller = await t.signIn("Draws");
  const plot = await make.plot("77/1");
  const { id } = await draft(seller, plot);
  const corner = (x: number, y: number) => [plot.longitude + x, plot.latitude + y];
  const aside = [corner(0.001, 0.001), corner(0.0012, 0.001), corner(0.0012, 0.0012)];
  const refused = await edit(seller, id, { boundary: aside }, "/property");
  expect(refused.body.problems.boundary.code).toBe("boundary_pin");
});

test("a property that is public, or has another seller, is not changed this way", async () => {
  const seller = await t.signIn("Published");
  const { offerId, propertyId } = await make.live(seller);
  const change = { typedAddress: "Lane 9, Shankar Nagar, Raipur" };
  expect((await edit(seller, offerId, change, "/property")).body.code).toBe("WRONG_STEP");

  const second = await t.signIn("Joins");
  const joined = await second.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "representative",
    propertyId,
  });
  expect((await edit(second, joined.body.id, change, "/property")).body.code).toBe("WRONG_STEP");
});

test("the preview shows the seller the page before it is public", async () => {
  const [seller, other] = await Promise.all([t.signIn("Previews"), t.signIn("Curious")]);
  const { id, propertyId } = await draft(seller);
  const seen = await seller.get(`/offers/${id}/preview`);
  expect(seen.body).toMatchObject({
    preview: true,
    page: "public",
    id: propertyId,
    sellers: [{ offerId: id, pricePaise: make.SALE.pricePaise }],
  });
  expect(seen.body.identity.unit).toBeUndefined();
  expect((await other.get(`/offers/${id}/preview`)).status).toBe(404);
  expect((await t.client().get(`/properties/${propertyId}`)).status).toBe(404);
});

/** A broker's offer whose owner can sign in, and a second seller of the same property. */
async function brokerSale(withOther = true) {
  const [broker, owner] = await Promise.all([t.signIn("Broker"), t.signIn("Agreed owner")]);
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  await t.owner.query("update authority set granted_by = $2 where offer_id = $1 and granted_by is not null", [
    offerId,
    owner.id,
  ]);
  let other: string | undefined;
  if (withOther) {
    other = (await make.live(await t.signIn("Second seller"), { propertyId, role: "representative" })).offerId;
  }
  const closed = await broker.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect(closed.body).toEqual({ closed: [offerId], ownerMustConfirm: true });
  const [report] = (await owner.get("/me/sale-reports")).body.items;
  expect(report).toMatchObject({ offerId, reason: "sold" });
  return { broker, owner, offerId, propertyId, other, reportId: report.id as string };
}

test("an owner who confirms a broker's sale closes the other offers", async () => {
  const sale = await brokerSale();
  expect(await make.statusOf(sale.other!)).toBe("live");
  expect((await sale.broker.post(`/me/sale-reports/${sale.reportId}`, { answer: "yes" })).status).toBe(404);
  const answered = await sale.owner.post(`/me/sale-reports/${sale.reportId}`, { answer: "yes" });
  expect(answered.body).toEqual({ closed: [sale.other] });
  expect(await make.statusOf(sale.other!)).toBe("closed");
  expect((await sale.owner.get("/me/sale-reports")).body.items).toEqual([]);
});

test("a sale the owner denies leaves the others and opens a case", async () => {
  const sale = await brokerSale();
  const path = `/me/sale-reports/${sale.reportId}`;
  expect((await sale.owner.post(path, { answer: "no" })).body).toEqual({ closed: [] });
  expect(await make.statusOf(sale.other!)).toBe("live");
  const { rows } = await t.owner.query("select raised_by from complaint where subject_id = $1", [sale.offerId]);
  expect(rows).toEqual([{ raised_by: sale.owner.id }]);
  expect((await sale.owner.post(path, { answer: "yes" })).body.code).toBe("WRONG_STEP");
});

test("seven days of silence close the others, also when the broker was the only seller", async () => {
  const [sale, alone] = [await brokerSale(), await brokerSale(false)];
  await closeUnansweredSales(make.worker);
  expect(await make.statusOf(sale.other!)).toBe("live");
  await t.owner.query("update sale_report set answer_by = now() where id = any($1)", [[sale.reportId, alone.reportId]]);
  await closeUnansweredSales(make.worker);
  expect(await make.statusOf(sale.other!)).toBe("closed");
  const { rows } = await t.owner.query("select answer from sale_report where id = any($1)", [
    [sale.reportId, alone.reportId],
  ]);
  expect(rows).toEqual([{ answer: "yes" }, { answer: "yes" }]);
});

test("nobody can see or change another person's offer", async () => {
  const [a, b] = await Promise.all([t.signIn("Mine"), t.signIn("Not mine")]);
  const made = await a.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const path = `/offers/${made.body.id}`;
  const tries = await Promise.all([
    b.get(path),
    b.patch(path, { pricePaise: 100_00 }),
    b.post(`${path}/submit`),
    b.post(`${path}/close`, { reason: "sold" }),
    b.post(`${path}/media`, { kind: "photo", bytes: 10 }),
    b.post(`${path}/authority`, { kind: "owner_consent", ownerContact: a.phone }),
  ]);
  expect(tries.map((reply) => reply.status)).toEqual([404, 404, 404, 404, 404, 404]);
});

test("an owner's sale closes every sale offer, and a broker's word does not", async () => {
  const owner = await t.signIn("Selling");
  const { propertyId, offerId } = await make.live(owner);
  const other = await t.signIn("Holds power");
  const helper = await make.live(other, { propertyId, role: "representative" });
  expect(helper.status).toBe("live");
  const saver = await t.signIn("Watcher");
  await t.owner.query("insert into saved_property values ($1, $2)", [saver.id, propertyId]);
  const second = await other.post(`/offers/${helper.offerId}/close`, { reason: "sold" });
  expect(second.body).toEqual({ closed: [helper.offerId], ownerMustConfirm: true });
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect((await t.client().get(`/properties/${propertyId}`)).body).toMatchObject({ available: false });
  expect((await saver.get("/me/notifications")).body.items[0].template).toBe("saved_closed");
});
