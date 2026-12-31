import { afterAll, beforeAll, expect, test } from "vitest";
import { runFees } from "../src/clock/fees.ts";
import { priceAt } from "../src/fees.ts";
import { company, standIn, useCompany } from "../src/payment-company.ts";
import { settlePayment } from "../src/payments.ts";
import { switches } from "../src/settings.ts";
import { saveTops } from "../src/top-counts.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
const before = { company: company(), payments: switches.payments };

const TIERS = [
  { from: 1, paise: 199_00 },
  { from: 2, paise: 125_00 },
  { from: 6, paise: 115_00 },
  { from: 21, paise: 110_00 },
  { from: 51, paise: 100_00 },
];
const DAY = 86_400_000;
const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const row = async (text: string, values: unknown[] = []) => (await rows(text, values))[0];
const status = async (offerId: string) =>
  row("select status, closed_reason as reason from offer where id = $1", [offerId]);
const live = async (seller: Client & { id: string }, spot = "Saddu") =>
  make.live(seller, { property: await make.home(await make.spot(spot)) });
let reference = 0;
const pay = (paymentId: string, amountPaise: number) =>
  make.worker
    .transaction()
    .execute((trx) => settlePayment(trx, paymentId, { paid: true, reference: `fee-${++reference}`, amountPaise }));
type Wish = { offerId?: string; placeId?: string; sponsored?: boolean; onlyExtra?: boolean };
async function buy(who: Client, wishes: Wish[]) {
  const { status: quoted, body } = await who.post("/me/places/quote", { wishes });
  expect(quoted, JSON.stringify(body)).toBe(200);
  const { total } = body;
  const made = await who.post("/me/places/orders", { wishes, total });
  expect(made.status).toBe(201);
  await pay(made.body.payment.id, total);
  return made.body;
}
const placeOf = async (who: Client, offerId: string) =>
  (await who.get("/me/places")).body.places.find((one: { offerId: string }) => one.offerId === offerId);
/** The fee began so many days ago, and the prices of now before it. */
const begin = async (days: number) => {
  await t.owner.query(
    "update fee_price set active_from = now() - interval '40 days' where active_to is null and active_from <= now()",
  );
  await t.owner.query(
    "update product_setting set enabled = true, starts_at = now() - make_interval(days => $1) where name = 'listing_fee'",
    [days],
  );
};
const age = (offerId: string, change: string) =>
  t.owner.query(`update fee_place set ${change} where offer_id = $1 and ended_at is null`, [offerId]);
/** Every payment of this seller came longer ago than money goes back by itself. */
const longAgo = (seller: { id: string }) =>
  t.owner.query("update payment set paid_at = now() - interval '5 days' where account_id = $1", [seller.id]);
const leftOf = (place: { paidUntil: string }) => Math.round((Date.parse(place.paidUntil) - Date.now()) / DAY);
const off = () => t.owner.query("update product_setting set enabled = false where name = 'listing_fee'");

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await make.staffMember("admin");
  useCompany(standIn());
  switches.payments = true;
});
afterAll(async () => {
  useCompany(before.company);
  switches.payments = before.payments;
  await make.stop();
  await t.stop();
});

test("one more listing never makes the total lower", () => {
  expect(priceAt(TIERS, 1)).toBe(199_00);
  expect(priceAt(TIERS, 5)).toBe(125_00);
  let total = 0;
  const totals = Array.from({ length: 100 }, (_, at) => (total += priceAt(TIERS, at + 1)));
  expect([1, 5, 10, 20, 50, 100].map((n) => totals[n - 1])).toEqual([
    199_00, 699_00, 1_274_00, 2_424_00, 5_724_00, 10_724_00,
  ]);
});

test("a price is checked, and the fee begins only after the promised notice", async () => {
  const add = (tiers: object[]) =>
    admin.post("/staff/listing-prices", { tiers, sponsoredPaise: 100_00, reason: "The first prices" });
  expect((await add([{ from: 2, paise: 199_00 }])).status).toBe(400);
  expect((await add([{ from: 1, paise: 50_00 }])).status).toBe(400);
  expect(
    (
      await add([
        { from: 1, paise: 100_00 },
        { from: 2, paise: 199_00 },
      ])
    ).status,
  ).toBe(400);
  expect((await add(TIERS)).status).toBe(201);
  const start = (days: number | null) =>
    admin.put("/staff/listing-fee", {
      startsAt: days === null ? null : new Date(Date.now() + days * DAY).toISOString(),
      reason: "The client starts to charge",
    });
  expect((await start(29)).status).toBe(400);
  switches.payments = false;
  expect((await start(31)).body.code).toBe("SWITCHED_OFF");
  switches.payments = true;
  expect((await start(31)).status).toBe(200);

  const seller = await t.signIn("Told in time");
  const { offerId } = await live(seller);
  await runFees(make.worker);
  await runFees(make.worker);
  const told = await rows(
    "select 1 from notification where account_id = $1 and template = 'fee_begins' and channel = 'site'",
    [seller.id],
  );
  expect(told).toHaveLength(1);
  expect((await status(offerId)).status).toBe("live");
  const shown = (await t.client().get("/listing-prices")).body;
  expect(shown.items).toHaveLength(1);
  expect(Date.parse(shown.start)).toBeGreaterThan(Date.now() + 30 * DAY);
  await start(null);
});

test("a listing without a paid place is hidden after the days of grace, and comes back when it is paid", async () => {
  await off();
  const seller = await t.signIn("Pays late");
  const { offerId } = await live(seller);
  await begin(2);
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
  await begin(4);
  await runFees(make.worker);
  expect(await status(offerId)).toEqual({ status: "paused", reason: "unpaid" });
  // Saying that it is still there does not show it for nothing.
  await seller.post(`/offers/${offerId}/confirm-availability`);
  expect((await status(offerId)).reason).toBe("unpaid");

  const quoted = (await seller.post("/me/places/quote", { wishes: [{ offerId }] })).body;
  expect(quoted).toMatchObject({ total: 199_00, taxPercent: 0, lines: [{ days: 30, paise: 199_00 }] });
  expect((await seller.post("/me/places/orders", { wishes: [{ offerId }], total: 1_00 })).body.code).toBe(
    "PRICE_CHANGED",
  );
  await buy(seller, [{ offerId }]);
  expect((await status(offerId)).status).toBe("live");
  const place = await placeOf(seller, offerId);
  expect(Math.round((Date.parse(place.paidUntil) - Date.now()) / DAY)).toBe(30);
  // A second notice of the same payment adds nothing.
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
});

test("control over the own property stays free while the fee is on", async () => {
  await off();
  const broker = await t.signIn("Broker who pays");
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  await begin(4);
  const owner = await t.signIn("Owner who lists nothing");
  await make.verify(owner);
  const { id: claim } = (await owner.post(`/properties/${propertyId}/claim`)).body;
  const paper = await make.paper(owner, claim);
  const [reviewer] = await make.reviewers();
  await reviewer!.get("/staff/queues/authority");
  const decision = { result: "passed", reason: "Deed read" };
  expect((await reviewer!.post(`/staff/authority/${paper.id}/decision`, decision)).status).toBe(200);
  expect((await owner.get("/me/places")).body).toMatchObject({ places: [], waiting: [] });
  const removed = await owner.post(`/properties/${propertyId}/other-offers/${offerId}/take-down`);
  expect(removed.status).toBeLessThan(300);
  await runFees(make.worker);
  expect((await status(claim)).reason).not.toBe("unpaid");
  expect(await row("select count(*)::int as n from fee_order where account_id = $1", [owner.id])).toEqual({ n: 0 });
});

test("the switch off shows again what waited for money", async () => {
  await off();
  const seller = await t.signIn("Waits for the switch");
  const { offerId } = await live(seller);
  await begin(9);
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("paused");
  await off();
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
});

test("all places end on one day, the price falls with the count, and a renewal follows the old days", async () => {
  await off();
  const seller = await t.signIn("Many flats");
  const [a, b] = [await live(seller), await live(seller)];
  await begin(4);
  await buy(seller, [{ offerId: a.offerId }]);
  await t.owner.query("update fee_place set paid_until = now() + interval '20 days' where offer_id = $1", [a.offerId]);
  const second = (await seller.post("/me/places/quote", { wishes: [{ offerId: b.offerId }] })).body;
  expect(second.lines[0]).toMatchObject({ days: 20, paise: Math.round((125_00 * 20) / 30) });
  // So few days are not worth a payment of their own.
  await t.owner.query("update fee_place set paid_until = now() + interval '4 days' where offer_id = $1", [a.offerId]);
  expect((await seller.post("/me/places/quote", { wishes: [{ offerId: b.offerId }] })).body.lines[0].days).toBe(34);
  await buy(seller, [{ offerId: b.offerId }]);
  const [pa, pb] = [await placeOf(seller, a.offerId), await placeOf(seller, b.offerId)];
  const renewed = (await seller.post("/me/places/quote", { wishes: [{ placeId: pa.id }] })).body;
  expect(renewed.lines[0].days).toBe(30);
  await buy(seller, [{ placeId: pa.id }]);
  const after = await placeOf(seller, a.offerId);
  expect(Math.abs(Date.parse(after.paidUntil) - Date.parse(pb.paidUntil))).toBeLessThan(DAY);
});

test("the days stand still while a check hides the listing, and run on when its seller does not confirm", async () => {
  await off();
  const seller = await t.signIn("Hidden seller");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId }]);
  const until = async () =>
    Date.parse((await row("select paid_until from fee_place where offer_id = $1", [offerId])).paid_until);
  const first = await until();
  await t.owner.query("update offer set status = 'checking', closed_reason = 'media' where id = $1", [offerId]);
  await t.owner.query("update fee_place set stopped_at = stopped_at - interval '5 days' where offer_id = $1", [
    offerId,
  ]);
  await t.owner.query("update offer set status = 'live', closed_reason = null where id = $1", [offerId]);
  expect(Math.round(((await until()) - first) / DAY)).toBe(5);
  await t.owner.query("update offer set status = 'paused', closed_reason = 'not_confirmed' where id = $1", [offerId]);
  expect((await row("select stopped_at from fee_place where offer_id = $1", [offerId])).stopped_at).toBeNull();
  await t.owner.query("update offer set status = 'live', closed_reason = null where id = $1", [offerId]);
  // A question about who owns it stops new contact, so these days are given back as well.
  const { property_id: propertyId } = await row("select property_id from offer where id = $1", [offerId]);
  await t.owner.query("update property set status = 'frozen' where id = $1", [propertyId]);
  await t.owner.query("update fee_place set stopped_at = stopped_at - interval '3 days' where offer_id = $1", [
    offerId,
  ]);
  await t.owner.query("update property set status = 'open' where id = $1", [propertyId]);
  expect(Math.round(((await until()) - first) / DAY)).toBe(8);
});

test("after a sale the place takes the next listing by itself, and else changes twice in a period", async () => {
  await off();
  const seller = await t.signIn("Sells one");
  const [a, b, c, d] = [await live(seller), await live(seller), await live(seller), await live(seller)];
  await begin(4);
  await buy(seller, [{ offerId: a.offerId }]);
  await runFees(make.worker);
  expect((await status(b.offerId)).reason).toBe("unpaid");
  const place = await placeOf(seller, a.offerId);
  const move = (offerId: string) => seller.put(`/me/places/${place.id}/listing`, { offerId });
  expect((await move(b.offerId)).status).toBe(204);
  expect((await status(a.offerId)).reason).toBe("unpaid");
  expect((await status(b.offerId)).status).toBe("live");
  expect((await move(c.offerId)).status).toBe(204);
  expect((await move(d.offerId)).body.code).toBe("ONLY_ONCE");
  await seller.post(`/offers/${c.offerId}/close`, { reason: "withdrawn" });
  await seller.post(`/offers/${d.offerId}/confirm-availability`);
  expect((await status(d.offerId)).status).toBe("live");
  expect((await placeOf(seller, d.offerId)).id).toBe(place.id);
});

test("within two days the money goes back once for a property, and the listing leaves the site", async () => {
  await off();
  const seller = await t.signIn("Changes the mind");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId }]);
  const place = await placeOf(seller, offerId);
  expect(place.canEnd).toBe(true);
  expect((await (await t.signIn("Not theirs")).delete(`/me/places/${place.id}`)).status).toBe(404);
  expect((await seller.delete(`/me/places/${place.id}`)).body).toEqual({ refundPaise: 199_00, stays: false });
  expect((await status(offerId)).reason).toBe("unpaid");
  expect((await seller.delete(`/me/places/${place.id}`)).status).toBe(404);
  await buy(seller, [{ offerId }]);
  const again = await placeOf(seller, offerId);
  expect(again.canEnd).toBe(false);
  expect((await seller.delete(`/me/places/${again.id}`)).body.code).toBe("ONLY_ONCE");
});

test("money for an order that another one replaced goes back, and an old one is not paid twice", async () => {
  await off();
  const seller = await t.signIn("Orders twice");
  const { offerId } = await live(seller);
  await begin(4);
  const ask = async (sponsored: boolean) => {
    const wishes = [{ offerId, sponsored }];
    const { total } = (await seller.post("/me/places/quote", { wishes })).body;
    return (await seller.post("/me/places/orders", { wishes, total })).body;
  };
  const [first, second] = [await ask(false), await ask(true)];
  expect(second.total).toBe(299_00);
  await pay(first.payment.id, first.total);
  expect(await rows("select amount_paise::int as paise from refund where payment_id = $1", [first.payment.id])).toEqual(
    [{ paise: 199_00 }],
  );
  expect(await placeOf(seller, offerId)).toBeUndefined();
  await pay(second.payment.id, second.total);
  expect(await placeOf(seller, offerId)).toMatchObject({ sponsored: true });
});

test("a city can be free while the others pay", async () => {
  await off();
  const seller = await t.signIn("Free city");
  const { offerId } = await live(seller);
  await begin(4);
  const { parent } = await row(
    "select l.parent_id as parent from offer o join property p on p.id = o.property_id join locality l on l.id = p.locality_id where o.id = $1",
    [offerId],
  );
  const free = await admin.post("/staff/listing-prices", {
    cityId: parent,
    tiers: [{ from: 1, paise: 0 }],
    sponsoredPaise: 0,
    reason: "Fills first",
  });
  expect(free.status).toBe(201);
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
  expect((await seller.post("/me/places/quote", { wishes: [{ offerId }] })).status).toBe(404);
  // The end of a free price costs money, so it waits for the promised notice, and the seller hears of it.
  const ended = await admin.post(`/staff/listing-prices/${free.body.id}/end`, { reason: "The city is full now" });
  expect(Math.round((Date.parse(ended.body.activeTo) - Date.now()) / DAY)).toBe(30);
  await runFees(make.worker);
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
  const told = "select 1 from notification where account_id = $1 and template = 'fee_changes' and channel = 'site'";
  expect(await rows(told, [seller.id])).toHaveLength(1);
  await t.owner.query(
    "update fee_price set active_from = now() - interval '9 days', active_to = now() - interval '1 day' where id = $1",
    [free.body.id],
  );
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("live");
  await t.owner.query("update fee_price set active_to = now() - interval '4 days' where id = $1", [free.body.id]);
  await runFees(make.worker);
  expect((await status(offerId)).status).toBe("paused");
});

test("a higher price waits for the notice and can be called off, a lower one holds at once", async () => {
  await off();
  await begin(4);
  const mark = 77_00_00_000_00;
  const add = async (tiers: object[], more: object = {}) =>
    (
      await admin.post("/staff/listing-prices", {
        fromPaise: mark,
        toPaise: mark + 100,
        tiers,
        sponsoredPaise: 100_00,
        reason: "The plan of prices",
        ...more,
      })
    ).body;
  const days = (moment: string) => Math.round((Date.parse(moment) - Date.now()) / DAY) + 0;
  const shown = async () =>
    (await t.client().get("/listing-prices")).body.items.filter((one: { fromPaise: number }) => one.fromPaise === mark);
  // For a new case nobody can say what others pay there now.
  const first = await add([{ from: 1, paise: 300_00 }]);
  expect(days(first.activeFrom)).toBe(30);
  await t.owner.query("update fee_price set active_from = now() - interval '1 day' where id = $1", [first.id]);
  const lower = await add([
    { from: 1, paise: 300_00 },
    { from: 5, paise: 200_00 },
  ]);
  expect(days(lower.activeFrom)).toBe(0);
  // Cheaper for one, dearer for the tenth.
  const mixed = await add([{ from: 1, paise: 250_00 }]);
  expect(days(mixed.activeFrom)).toBe(30);
  expect((await shown()).map((one: { id: string; later: boolean }) => [one.id, one.later])).toEqual([
    [lower.id, false],
    [mixed.id, true],
  ]);
  // Another one takes the place of what has not begun.
  const dearer = await add([{ from: 1, paise: 400_00 }]);
  expect((await shown()).map((one: { id: string }) => one.id)).toEqual([lower.id, dearer.id]);
  expect((await admin.post(`/staff/listing-prices/${lower.id}/end`, { reason: "Ends already" })).status).toBe(409);
  expect((await admin.post(`/staff/listing-prices/${dearer.id}/end`, { reason: "Called off" })).status).toBe(200);
  expect(await shown()).toMatchObject([{ id: lower.id, activeTo: null }]);
  // A band that ends lower leaves its upper part to another price.
  expect(days((await add([{ from: 1, paise: 100_00 }], { toPaise: mark + 50 })).activeFrom)).toBe(30);
  expect(days((await add([{ from: 1, paise: 0 }], { sponsoredPaise: 0 })).activeFrom)).toBe(0);
  await t.owner.query("update fee_price set active_to = active_from where from_paise = $1", [mark]);
});

test("a renewal keeps the sponsored days that were paid, and asks only for those that were not", async () => {
  await off();
  const seller = await t.signIn("Sponsors for a while");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId, sponsored: true }]);
  await age(offerId, "paid_until = now() + interval '12 days'");
  const { id: placeId } = await placeOf(seller, offerId);
  const quoted = (wish: object) => seller.post("/me/places/quote", { wishes: [{ placeId, ...wish }] });
  await buy(seller, [{ placeId }]);
  const place = await placeOf(seller, offerId);
  expect(place.sponsored).toBe(true);
  expect(leftOf({ paidUntil: place.sponsoredUntil })).toBe(12);
  expect(leftOf(place)).toBe(42);
  // 30 of the 42 days have no extra yet.
  const extra = (await quoted({ sponsored: true, onlyExtra: true })).body.lines;
  expect(extra).toMatchObject([{ days: 30, paise: 100_00, onlyExtra: true }]);
  expect((await quoted({ sponsored: true })).body.lines).toMatchObject([{ days: 30, paise: 199_00 + 100_00 + 100_00 }]);
  await age(offerId, "sponsored_until = now() - interval '1 day'");
  expect((await placeOf(seller, offerId)).sponsored).toBe(false);
  await buy(seller, [{ placeId, sponsored: true, onlyExtra: true }]);
  expect(await placeOf(seller, offerId)).toMatchObject({ sponsored: true, sponsoredUntil: null });
  expect((await quoted({ sponsored: true, onlyExtra: true })).body.code).toBe("WRONG_STEP");
});

test("money back takes off only the days it paid for", async () => {
  await off();
  const seller = await t.signIn("Keeps the old days");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId }]);
  await longAgo(seller);
  await age(offerId, "paid_until = now() + interval '9 days'");
  const { id: placeId, canEnd } = await placeOf(seller, offerId);
  expect(canEnd).toBe(false);
  await buy(seller, [{ placeId, sponsored: true }]);
  const both = await placeOf(seller, offerId);
  expect(leftOf(both)).toBe(39);
  expect(both).toMatchObject({ canEnd: true, stays: true, sponsored: true });
  // 30 days with the extra, and the extra for the 9 days before.
  expect((await seller.delete(`/me/places/${placeId}`)).body).toEqual({ refundPaise: 299_00 + 30_00, stays: true });
  const after = await placeOf(seller, offerId);
  expect(leftOf(after)).toBe(9);
  expect(after).toMatchObject({ canEnd: false, sponsored: false });
  expect((await status(offerId)).status).toBe("live");
});

test("staff who give one order back leave the days of the others", async () => {
  await off();
  const seller = await t.signIn("Paid two orders");
  const { offerId } = await live(seller);
  await begin(4);
  const first = await buy(seller, [{ offerId, sponsored: true }]);
  const { id: placeId } = await placeOf(seller, offerId);
  await buy(seller, [{ placeId }]);
  const back = (paise: number) =>
    admin.post(`/staff/payments/${first.payment.id}/refund`, {
      amountPaise: paise,
      reason: "It was not what was shown",
    });
  expect((await back(100_00)).status).toBe(201);
  expect(leftOf(await placeOf(seller, offerId))).toBe(60);
  expect((await back(199_00)).status).toBe(201);
  const place = await placeOf(seller, offerId);
  expect(leftOf(place)).toBe(30);
  expect((await status(offerId)).status).toBe("live");
  // What staff gave back already is not offered again.
  expect((await seller.delete(`/me/places/${placeId}`)).body).toEqual({ refundPaise: 199_00, stays: false });
  expect((await status(offerId)).reason).toBe("unpaid");
});

test("a place that ended long ago is bought like a new one", async () => {
  await off();
  const seller = await t.signIn("Comes back");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId }]);
  await age(offerId, "paid_until = now() - interval '61 days', started_at = now() - interval '91 days'");
  await runFees(make.worker);
  expect((await status(offerId)).reason).toBe("unpaid");
  const shown = (await seller.get("/me/places")).body;
  expect([shown.places.length, shown.waiting.length]).toEqual([0, 1]);
  await buy(seller, [{ offerId }]);
  expect(leftOf(await placeOf(seller, offerId))).toBe(30);
  expect((await status(offerId)).status).toBe("live");
});

test("days that never began start with the next listing, and stopped days go with the place", async () => {
  await off();
  const seller = await t.signIn("Never shown the first");
  const [a, b, c] = [await live(seller), await live(seller), await live(seller)];
  await begin(4);
  await t.owner.query("update offer set status = 'checking' where id = $1", [a.offerId]);
  await buy(seller, [{ offerId: a.offerId }]);
  // The order looked at the listing again, so put it back to before it was shown.
  await t.owner.query("update offer set status = 'closed' where id = $1", [a.offerId]);
  await t.owner.query(
    "update fee_place set started_at = null, paid_until = null, stopped_at = null, days_waiting = 30 where offer_id = $1",
    [a.offerId],
  );
  await runFees(make.worker);
  const states = [await placeOf(seller, b.offerId), await placeOf(seller, c.offerId)].filter(Boolean);
  expect(states).toHaveLength(1);
  expect(states[0].daysWaiting).toBe(0);
  expect(leftOf(states[0])).toBe(30);
  const [from, to] = states[0].offerId === b.offerId ? [b, c] : [c, b];
  await t.owner.query("update offer set status = 'checking' where id = $1", [from.offerId]);
  await age(from.offerId, "stopped_at = now() - interval '6 days', paid_until = paid_until - interval '26 days'");
  expect((await seller.put(`/me/places/${states[0].id}/listing`, { offerId: to.offerId })).status).toBe(204);
  expect(leftOf(await placeOf(seller, to.offerId))).toBe(10);
});

test("an old price does not hold for a renewal, and a place that lasts long enough is left out", async () => {
  await off();
  const seller = await t.signIn("Renews at the price of today");
  const [a, b] = [await live(seller), await live(seller)];
  await begin(4);
  await buy(seller, [{ offerId: a.offerId }]);
  await longAgo(seller);
  const old = await row(
    "insert into fee_price (tiers, sponsored_paise, added_by, active_from, active_to) select '[{\"from\": 1, \"paise\": 50000}]', 0, added_by, now() - interval '90 days', now() - interval '60 days' from fee_price limit 1 returning id",
  );
  await t.owner.query(
    "update fee_place set price_id = $2, paid_until = now() + interval '2 days' where offer_id = $1",
    [a.offerId, old.id],
  );
  await buy(seller, [{ offerId: b.offerId }]);
  await age(b.offerId, "paid_until = now() + interval '50 days'");
  const [pa, pb] = [await placeOf(seller, a.offerId), await placeOf(seller, b.offerId)];
  const wishes = [{ placeId: pa.id }, { placeId: pb.id }];
  const { lines, total } = (await seller.post("/me/places/quote", { wishes })).body;
  // The other place counts as the first of the two.
  expect(lines).toMatchObject([{ placeId: pa.id, days: 30, paise: 125_00 }]);
  expect(total).toBe(125_00);
  await buy(seller, wishes);
  expect((await row("select price_id from fee_place where id = $1", [pa.id])).price_id).not.toBe(old.id);
});

test("who left an office pays and counts for the own listings alone", async () => {
  await off();
  const [boss, member] = [await t.signIn("Head of the office"), await t.signIn("Once at the office")];
  const office = await row(
    "insert into organisation (name, kind, created_by) values ('Fee office', 'broker', $1) returning id",
    [boss.id],
  );
  for (const one of [boss, member])
    await t.owner.query(
      "insert into organisation_member (organisation_id, account_id, role) values ($1, $2, 'member')",
      [office.id, one.id],
    );
  const [shared, own] = [await live(boss), await live(member)];
  await begin(4);
  await buy(boss, [{ offerId: shared.offerId }]);
  await t.owner.query("update fee_place set organisation_id = $2 where offer_id = $1", [shared.offerId, office.id]);
  const paise = async () =>
    (await member.post("/me/places/quote", { wishes: [{ offerId: own.offerId }] })).body.lines[0].paise;
  expect(await paise()).toBeLessThanOrEqual(125_00);
  await t.owner.query("update organisation_member set left_at = now() where account_id = $1", [member.id]);
  expect(await paise()).toBe(199_00);
  const { id: placeId } = await placeOf(boss, shared.offerId);
  expect((await member.post("/me/places/quote", { wishes: [{ placeId }] })).status).toBe(404);
});

test("sponsored and suggested listings stand above the results, labelled, and change nothing else", async () => {
  await off();
  const place = await make.place("Kota");
  const search = async (query = "") => (await t.client().get(`/search?locality=${place.id}${query}`)).body;
  const sellers = [];
  for (const name of ["Pays for the top", "Is suggested", "Ordinary"]) {
    const seller = await t.signIn(name);
    sellers.push({ seller, ...(await live(seller, "Kota")) });
  }
  const [paid, picked, plain] = sellers as [(typeof sellers)[0], (typeof sellers)[0], (typeof sellers)[0]];
  await begin(1);
  const without = await search();
  expect(without.top).toEqual([]);
  await buy(paid.seller, [{ offerId: paid.offerId, sponsored: true }]);
  const pick = { propertyId: picked.propertyId, reason: "A good example of photos" };
  expect((await admin.post("/staff/suggested", pick)).status).toBe(201);
  expect((await admin.post("/staff/suggested", pick)).status).toBe(404);

  const page = await search();
  expect(page.top.map((one: { id: string; label: string }) => [one.id, one.label])).toEqual([
    [paid.propertyId, "sponsored"],
    [picked.propertyId, "suggested"],
  ]);
  expect(page.top[0]).toMatchObject({ seller: "Pays for the top", sellerRole: "owner" });
  // The seller sees how often. A robot does not count, and saving twice adds nothing.
  await saveTops(t.db);
  const tops = async () =>
    (await row("select sum(tops)::int as n from offer_day where offer_id = $1", [paid.offerId])).n;
  const counted = await tops();
  expect(counted).toBeGreaterThan(0);
  await t.app.inject({ url: "/search?intent=sale", headers: { "user-agent": "Googlebot/2.1" } });
  await saveTops(t.db);
  expect(await tops()).toBe(counted);
  expect(page.items.map((one: { id: string }) => one.id)).toEqual([plain.propertyId]);
  expect(page.total).toBe(3);
  // The order of the others is the one without any payment.
  const order = without.items.map((one: { id: string }) => one.id).filter((id: string) => id === plain.propertyId);
  expect(page.items.map((one: { id: string }) => one.id)).toEqual(order);
  expect((await search("&type=farmland")).top).toEqual([]);
  expect(
    (await search(`&maxPrice=${page.top[0].low - 1}`)).top.every((one: { id: string }) => one.id !== paid.propertyId),
  ).toBe(true);
  // An open question takes it down from there at once.
  await t.owner.query(
    "insert into fraud_signal (offer_id, account_id, kind, fingerprint) select id, seller_id, 'odd_price', 'test' from offer where id = $1",
    [paid.offerId],
  );
  expect((await search()).top.map((one: { id: string }) => one.id)).toEqual([picked.propertyId]);
  const [{ id }] = (await admin.get("/staff/top")).body.picks;
  expect((await admin.delete(`/staff/suggested/${id}`)).status).toBe(204);
  expect((await search()).top).toEqual([]);
});

test("sponsored and suggested listings stay on top in every order, each kind in places of its own, and only where they fit", async () => {
  await off();
  const place = await make.place("Korba");
  const seller = await t.signIn("Has many homes");
  const homes: { propertyId: string; offerId: string }[] = [];
  for (let at = 0; at < 9; at++) homes.push(await live(seller, "Korba"));
  const idOf = (at: number) => homes[at]!.propertyId;
  const add = async (at: number, more: object = {}) =>
    (await admin.post("/staff/suggested", { propertyId: idOf(at), reason: "Set by hand", ...more })).body.id as string;
  const picks = [await add(0), await add(1), await add(2), await add(3)];
  for (let at = 4; at < 8; at++) await add(at, { sponsored: true, days: 7 });

  const search = async (query = "") => (await t.client().get(`/search?locality=${place.id}${query}`)).body;
  const suggested = (reply: { top: { id: string; label: string }[] }) =>
    reply.top.filter((one) => one.label === "suggested").map((one) => one.id);
  for (const sort of ["best", "newest", "price_low", "price_high", "area_low", "area_high", "views"]) {
    const reply = await search(`&sort=${sort}`);
    expect(reply.top.map((one: { label: string }) => one.label)).toEqual([
      ...Array(3).fill("sponsored"),
      ...Array(3).fill("suggested"),
    ]);
    expect(suggested(reply)).toEqual([idOf(0), idOf(1), idOf(2)]);
    expect(reply.items).toHaveLength(3);
  }
  // What does not fit the filters is not above them either.
  expect((await search("&type=farmland")).top).toEqual([]);
  expect((await search("&intent=rent")).top).toEqual([]);

  expect((await admin.put("/staff/suggested/order", { ids: [picks[3], picks[0], picks[2], picks[1]] })).status).toBe(
    204,
  );
  expect(suggested(await search())).toEqual([idOf(3), idOf(0), idOf(2)]);

  const changed = await admin.patch(`/staff/suggested/${picks[3]}`, { sponsored: true, days: 3, reason: "Pays now" });
  expect(changed.body).toMatchObject({ sponsored: true });
  expect(Math.round((Date.parse(changed.body.endsAt) - Date.now()) / 86_400_000)).toBe(3);
  expect(suggested(await search())).toEqual([idOf(0), idOf(2), idOf(1)]);
  expect((await admin.patch(`/staff/suggested/${picks[0]}`, { reason: "Nothing to change" })).status).toBe(400);
  expect((await admin.patch(`/staff/suggested/${picks[0]}`, { days: 366, reason: "Too long" })).status).toBe(400);
  expect((await admin.post("/staff/suggested", { propertyId: idOf(8), reason: "Too short", days: 0 })).status).toBe(
    400,
  );

  // One that is hidden is on the list of the administrator with the reason, and on no page.
  await t.owner.query("update offer set status = 'paused' where id = $1", [homes[0]!.offerId]);
  expect(suggested(await search())).toEqual([idOf(2), idOf(1)]);
  const mine = (await admin.get("/staff/top")).body.picks.filter(
    (one: { seller: string }) => one.seller === "Has many homes",
  );
  expect(mine).toHaveLength(8);
  expect(mine.find((one: { id: string }) => one.id === picks[0])).toMatchObject({ away: "listing", sponsored: false });
  expect(mine.find((one: { id: string }) => one.id === picks[1])).toMatchObject({ away: null, propertyId: idOf(1) });

  for (const { id } of mine) expect((await admin.delete(`/staff/suggested/${id}`)).status).toBe(204);
  expect((await search()).top).toEqual([]);
  expect((await admin.patch(`/staff/suggested/${picks[0]}`, { days: 3, reason: "Over already" })).status).toBe(409);
  const reviewer = await make.staffMember("reviewer");
  expect((await reviewer.get("/staff/top")).status).toBe(403);
  expect((await reviewer.put("/staff/suggested/order", { ids: picks })).status).toBe(403);
});
test("support sees whose days end soon, and calls each once", async () => {
  await off();
  const seller = await t.signIn("To be called");
  const { offerId } = await live(seller);
  await begin(4);
  await buy(seller, [{ offerId }]);
  await t.owner.query("update fee_place set paid_until = now() + interval '2 days' where offer_id = $1", [offerId]);
  await runFees(make.worker);
  const told = await rows(
    "select data ->> 'days' as days from notification where account_id = $1 and template = 'fee_ends' and channel = 'site'",
    [seller.id],
  );
  expect(told).toEqual([{ days: "3" }]);
  const support = await make.staffMember("support");
  const list = async () =>
    (await support.get("/staff/queues/fee-calls")).body.items.filter(
      (one: { person: string }) => one.person === "To be called",
    );
  const [waiting] = await list();
  expect(waiting).toMatchObject({ person: "To be called", sponsored: false });
  expect((await support.post(`/staff/fee-calls/${waiting.id}/called`, { reason: "Pays tomorrow" })).status).toBe(200);
  expect(await list()).toEqual([]);
});
