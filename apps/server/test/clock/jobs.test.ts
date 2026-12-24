import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
import { findSignals } from "../../src/clock.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, PDF } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let seller: Client;
let offerId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Clock admin");
  await t.makeStaff(admin.id, "admin");
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const notices = async (who: Client) =>
  (await who.get("/me/notifications")).body.items.map((item: { template: string }) => item.template);

test("an offer that is not confirmed is paused after 14 days, ended later, and returns when confirmed", async () => {
  const seller = await t.signIn("Forgetful");
  const { offerId } = await make.live(seller);
  const age = (days: number) =>
    t.owner.query("update offer set availability_confirmed_at = now() - make_interval(days => $2) where id = $1", [
      offerId,
      days,
    ]);
  const status = async () => (await seller.get(`/offers/${offerId}`)).body.status;

  await age(13);
  await clock.reviewAvailability(make.worker);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("live");
  expect((await notices(seller)).filter((name: string) => name === "confirm_available")).toHaveLength(1);
  await age(15);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("paused");
  await seller.post(`/offers/${offerId}/confirm-availability`);
  expect(await status()).toBe("live");
  await age(45);
  await clock.reviewAvailability(make.worker);
  await clock.reviewAvailability(make.worker);
  expect(await status()).toBe("expired");
  expect((await seller.post(`/offers/${offerId}/reopen`)).body.status).toBe("draft");
});

test("an expired identity check hides the offer and the badge", async () => {
  const seller = await t.signIn("Expired");
  const { offerId, propertyId } = await make.live(seller);
  await t.owner.query("update verification set expires_at = now() - interval '1 minute' where account_id = $1", [
    seller.id,
  ]);
  await clock.endOldChecks(make.worker);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("checking");
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toEqual([]);
  await make.verify(seller);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("live");
});

test("a late report reaches an administrator once", async () => {
  const { number } = (
    await t.client().post("/complaints", { category: "service", subjectType: "service", description: "No reply yet" })
  ).body;
  await clock.raiseLateComplaints(make.worker);
  const late = async () =>
    (await admin.get("/me/notifications")).body.items.filter(
      (item: { data: { number?: number } }) => item.data.number === number,
    );
  expect(await late()).toHaveLength(0);
  await t.owner.query(
    "update complaint set created_at = now() - interval '6 days', acknowledged_at = now(), resolve_by = now() + interval '1 day' where number = $1",
    [number],
  );
  await clock.raiseLateComplaints(make.worker);
  await clock.raiseLateComplaints(make.worker);
  expect(await late()).toHaveLength(1);
});

test("a daily alert comes once a day, leaves out sold homes and stops when consent ends", async () => {
  const buyer = await t.signIn("Alerted");
  const { id: localityId } = await make.place("Mowa");
  await buyer.post("/me/searches", { name: "Mowa", filters: { locality: localityId } });
  const age = () =>
    t.owner.query("update saved_search set last_sent_at = now() - interval '25 hours' where account_id = $1", [
      buyer.id,
    ]);
  const count = async () => (await notices(buyer)).filter((name: string) => name === "search_match").length;

  await age();
  await clock.sendSearchAlerts(make.worker);
  expect(await count()).toBe(0);
  const seller = await t.signIn("Mowa seller");
  const offer = await make.live(seller, { property: await make.home(await make.spot("Mowa")) });
  await clock.sendSearchAlerts(make.worker);
  expect(await count()).toBe(0);
  await age();
  await clock.sendSearchAlerts(make.worker);
  await clock.sendSearchAlerts(make.worker);
  expect(await count()).toBe(1);
  await seller.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
  await age();
  await clock.sendSearchAlerts(make.worker);
  expect(await count()).toBe(1);
  await make.live(await t.signIn("Mowa two"), { property: await make.home(await make.spot("Mowa")) });
  await buyer.post("/me/consents", { purpose: "alerts", given: false });
  await age();
  await clock.sendSearchAlerts(make.worker);
  expect(await count()).toBe(1);
});

test("prices and the monthly report are counted, and a second run adds nothing", async () => {
  await make.live(await t.signIn("Priced"));
  for (let i = 0; i < 2; i++) {
    await clock.measurePrices(make.worker);
    await clock.publishTrustReport(make.worker);
  }
  const { items } = (await t.client().get("/trust-report")).body;
  expect(items).toHaveLength(1);
  expect(items[0].figures).toHaveProperty("reportsLate");
  const { rows } = await t.owner.query(
    "select sum(record_count)::int as total from locality_price where month >= date_trunc('month', now())",
  );
  expect(rows[0].total).toBeGreaterThan(0);
});

test("unusual behaviour is shown to a reviewer once, and changes nothing by itself", async () => {
  const [reviewer] = await make.reviewers();
  const twin = await t.signIn("Twin One");
  const other = await t.signIn("Twin Two");
  const same = Buffer.concat([PDF, Buffer.from(`\n%${crypto.randomUUID()}`)]);
  await make.document(twin, "title", same);
  await make.document(other, "title", same);
  await t.owner.query(
    `insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
     select p.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, p.type, o.intent, 20, round(o.price_paise / p.area_sqft * 10)
     from offer o join property p on p.id = o.property_id where o.id = $1
     on conflict (locality_id, month, type, intent) do update set record_count = 20, median_paise_per_sqft = excluded.median_paise_per_sqft`,
    [offerId],
  );
  await findSignals(make.worker);
  await findSignals(make.worker);
  const items = (await reviewer!.get("/staff/queues/signals")).body.items as Record<string, unknown>[];
  expect(items.filter((item) => item.kind === "same_paper" && item.accountId === twin.id)).toHaveLength(1);
  const odd = items.filter((item) => item.kind === "odd_price" && item.offerId === offerId);
  expect(odd).toHaveLength(1);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("live");
  const seen = { reason: "Family sale, price confirmed" };
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id}/decision`, seen)).status).toBe(200);
  expect((await reviewer!.post(`/staff/signals/${odd[0]!.id}/decision`, seen)).body.code).toBe("WRONG_STEP");
});
