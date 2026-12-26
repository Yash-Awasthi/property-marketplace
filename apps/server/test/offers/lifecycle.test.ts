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

test("a place that staff saw can still be corrected, and keeps that word while the pin stays", async () => {
  const seller = await t.signIn("Seen by staff");
  const home = await make.home();
  const { id, propertyId } = await draft(seller, home);
  await make.passLand(id);
  await t.owner.query("update property set location_from = 'site_visit' where id = $1", [propertyId]);
  const from = async () => {
    const { rows } = await t.owner.query(
      `select p.location_from as place, s.facts ->> 'locationFrom' as said from property p
       join property_submission s on s.property_id = p.id where p.id = $1`,
      [propertyId],
    );
    return rows[0];
  };
  const address = await edit(seller, id, { typedAddress: "Lane 12, Shankar Nagar, Raipur" }, "/property");
  expect(address.status).toBe(200);
  expect(await from()).toEqual({ place: "site_visit", said: "site_visit" });
  const checks = async () =>
    (
      await t.owner.query(
        `select count(*)::int as n from (
           select expires_at from site_visit where offer_id = $1 and result = 'passed'
           union all select expires_at from live_video_check where offer_id = $1 and result = 'passed') c
         where expires_at > now()`,
        [id],
      )
    ).rows[0].n;
  expect(await checks()).toBe(2);

  // What was seen at the old pin counts nowhere any more.
  const moved = await edit(seller, id, { latitude: home.latitude + 0.0002, different: true }, "/property");
  expect(moved.status).toBe(200);
  expect(await from()).toEqual({ place: "map", said: "map" });
  expect(await checks()).toBe(0);
});

test("a correction by a colleague is still there when the seller's papers pass", async () => {
  const [boss, seller] = await Promise.all([t.signIn("Boss"), t.signIn("Seller in an office")]);
  await make.verify(boss);
  await make.verify(seller);
  await boss.post("/office", { name: "Correct Homes", kind: "broker" });
  const invited = await boss.post("/office/invites", { contact: seller.phone, mayList: true });
  expect((await seller.post(`/me/office-invites/${invited.body.id}`, { answer: "yes" })).status).toBeLessThan(300);
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  const { id, propertyId } = made.body;
  const changed = await edit(boss, id, { typedAddress: "Lane 21, Shankar Nagar, Raipur" }, "/property");
  expect(changed.body.typedAddress).toBe("Lane 21, Shankar Nagar, Raipur");
  await make.verify(seller, "rera_agent");
  for (let i = 0; i < 3; i++) await make.photo(seller, id);
  await make.ownerSaysYes(id);
  await seller.post(`/offers/${id}/submit`);
  await make.evaluate(id);
  expect(await make.statusOf(id)).toBe("live");
  const { rows } = await t.owner.query(
    "select typed_address, details ->> 'addedBy' as by from property where id = $1",
    [propertyId],
  );
  expect(rows).toEqual([{ typed_address: "Lane 21, Shankar Nagar, Raipur", by: seller.id }]);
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
  const report = { category: "fraud", subjectType: "offer", subjectId: sale.offerId, description: "Asked for money" };
  expect((await sale.owner.post("/complaints", report)).status).toBe(201);
  expect((await sale.owner.post(path, { answer: "no" })).body).toEqual({ closed: [] });
  expect(await make.statusOf(sale.other!)).toBe("live");
  const { rows } = await t.owner.query(
    "select raised_by, category, group_id is null as head from complaint where subject_id = $1 order by number",
    [sale.offerId],
  );
  // One case for staff, however many reports there are about the offer.
  expect(rows).toEqual([
    { raised_by: sale.owner.id, category: "fraud", head: true },
    { raised_by: sale.owner.id, category: "wrong_details", head: false },
  ]);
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

test("an owner who closes and answers about the same sale at once is never stuck", async () => {
  const [broker, owner] = await Promise.all([t.signIn("Quick broker"), t.signIn("Quick owner")]);
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  await t.owner.query("update authority set granted_by = $2 where offer_id = $1 and granted_by is not null", [
    offerId,
    owner.id,
  ]);
  const own = (await make.live(owner, { propertyId, role: "owner" })).offerId;
  const other = (await make.live(await t.signIn("Third seller"), { propertyId, role: "representative" })).offerId;
  await broker.post(`/offers/${offerId}/close`, { reason: "sold" });
  const [report] = (await owner.get("/me/sale-reports")).body.items;

  const number = async (text: string) => Number((await t.owner.query(text)).rows[0].n);
  const deadlocks = () => number("select deadlocks as n from pg_stat_database where datname = current_database()");
  const waiting = () =>
    number(
      "select count(*) as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()",
    );
  const before = await deadlocks();
  const holder = await t.owner.connect();
  try {
    // Both have begun before either can end the last offer.
    await holder.query("begin");
    await holder.query("select 1 from offer where id = $1 for update", [other]);
    const closing = owner.post(`/offers/${own}/close`, { reason: "sold" });
    await expect.poll(waiting, { timeout: 10_000 }).toBe(1);
    const answering = owner.post(`/me/sale-reports/${report.id}`, { answer: "yes" });
    await expect.poll(waiting, { timeout: 10_000 }).toBe(2);
    await holder.query("commit");
    expect((await closing).status).toBe(200);
    // The first of the two settles the question too.
    expect([200, 409]).toContain((await answering).status);
  } finally {
    holder.release();
  }
  for (const id of [own, other]) expect(await make.statusOf(id)).toBe("closed");
  // The database tells of a deadlock up to a second later.
  await new Promise((done) => setTimeout(done, 1500));
  expect(await deadlocks()).toBe(before);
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

test("closing and reopening does not lift a pause by staff", async () => {
  const seller = await t.signIn("Paused by staff");
  const { offerId } = await make.live(seller);
  const [reviewer] = await make.reviewers();
  const act = (action: string) => reviewer.post(`/staff/offers/${offerId}/action`, { action, reason: "wrong_facts" });
  const own = (step: string, body: object = {}) => seller.post(`/offers/${offerId}/${step}`, body);
  expect((await act("pause")).status).toBe(200);
  expect((await own("confirm-availability")).body.code).toBe("WRONG_STEP");
  expect((await own("close", { reason: "withdrawn" })).status).toBe(200);
  expect((await own("reopen")).body.code).toBe("WRONG_STEP");
  // An offer that was reopened before the hold was kept.
  await setStatus(offerId, "draft");
  expect((await own("submit")).body.code).toBe("WRONG_STEP");
  await setStatus(offerId, "closed");
  expect((await act("pause")).body.code).toBe("WRONG_STEP");

  expect((await act("resume")).body).toEqual({ status: "closed" });
  expect((await act("resume")).body.code).toBe("WRONG_STEP");
  expect((await own("reopen")).body.status).toBe("draft");
  expect((await own("submit")).body.status).toBe("live");
});

test("one side of a dispute closes only its own offer", async () => {
  const { owner, offerId, rivalOfferId, propertyId } = await make.frozenProperty();
  const saver = await t.signIn("Watches the dispute");
  await t.owner.query("insert into saved_property values ($1, $2)", [saver.id, propertyId]);
  const before = await make.statusOf(rivalOfferId);
  expect((await owner.post(`/offers/${offerId}/close`, { reason: "sold" })).body).toEqual({ closed: [offerId] });
  expect(await make.statusOf(rivalOfferId)).toBe(before);
  const told = await t.owner.query("select 1 from notification where account_id = $1 and template = 'saved_closed'", [
    saver.id,
  ]);
  expect(told.rowCount).toBe(0);
});

test("an owner whose title has ended does not close the offers of others", async () => {
  const owner = await t.signIn("Title ended");
  const { offerId, propertyId } = await make.live(owner);
  const other = await make.live(await t.signIn("Still sells"), { propertyId, role: "representative" });
  await t.owner.query("update authority set expires_at = now() - interval '1 day' where offer_id = $1", [offerId]);
  const closed = await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect(closed.body).toEqual({ closed: [offerId], ownerMustConfirm: true });
  expect(await make.statusOf(other.offerId)).toBe("live");
});

test("the price history has the prices that were public and none that was tried in a draft", async () => {
  const seller = await t.signIn("Tries prices");
  const { offerId, propertyId } = await make.live(seller);
  await edit(seller, offerId, { pricePaise: 44_00_000_00 });
  await seller.post(`/offers/${offerId}/close`, { reason: "withdrawn" });
  await seller.post(`/offers/${offerId}/reopen`);
  for (const pricePaise of [31_00_000_00, 32_00_000_00]) await edit(seller, offerId, { pricePaise });
  const prices = async () =>
    (await t.client().get(`/properties/${propertyId}/history`)).body.prices.map(
      (row: { pricePaise: number }) => row.pricePaise,
    );
  expect(await prices()).toEqual([make.SALE.pricePaise, 44_00_000_00]);
  // Shown again with the last price, which counts from now.
  expect((await seller.post(`/offers/${offerId}/submit`)).body.status).toBe("live");
  expect(await prices()).toEqual([make.SALE.pricePaise, 44_00_000_00, 32_00_000_00]);
});
