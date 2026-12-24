import { createHmac } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../src/clock.ts";
import { env } from "../src/env.ts";
import { lastText } from "../src/sms.ts";
import { noticeText, TEMPLATES } from "../src/templates.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Clock admin");
  await t.makeStaff(admin.id, "admin");
});
afterAll(async () => {
  await t.owner.query("update product_setting set enabled = false");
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

test("two workers send each notice once, and it holds no private text", async () => {
  const person = await t.signIn("Texted");
  await t.signIn("Texted", person.phone);
  await Promise.all([clock.sendNotices(make.worker), clock.sendNotices(make.worker)]);
  expect(lastText(person.phone)).toBe(noticeText("new_sign_in", "en"));
  const { rows } = await t.owner.query("select sent_at from notification where account_id = $1 and channel = 'sms'", [
    person.id,
  ]);
  expect(rows).toHaveLength(1);
  expect(rows[0].sent_at).toBeTruthy();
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

test("papers are deleted after their time, unless a case holds them", async () => {
  const person = await t.signIn("Papers");
  const [old, held] = [await make.document(person), await make.document(person)];
  await t.owner.query("update document set delete_after = now() - interval '1 day' where account_id = $1", [person.id]);
  await t.owner.query("update document set held_for_case = $2 where id = $1", [held, crypto.randomUUID()]);
  await clock.deleteOldData(make.worker);
  expect((await person.get(`/documents/${old}/link`)).status).toBe(404);
  expect((await person.get(`/documents/${held}/link`)).status).toBe(200);
});

test("an offer's papers stay until a year after it ends, checked or not", async () => {
  const seller = await t.signIn("Papers of an offer");
  const offer = await make.live(seller);
  const { rows } = await t.owner.query("select document_id as id from authority where offer_id = $1", [offer.offerId]);
  const paper = rows[0].id as string;
  const unchecked = await make.document(seller);
  const left = async () => {
    await clock.deleteOldData(make.worker);
    const links = [paper, unchecked].map(async (id) => (await seller.get(`/documents/${id}/link`)).status === 200);
    return Promise.all(links);
  };
  await t.owner.query("update document set delete_after = now() - interval '1 day' where id = $1", [paper]);
  expect(await left()).toEqual([true, true]);
  await t.owner.query("update document set created_at = now() - interval '2 years' where id = $1", [unchecked]);
  await seller.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
  expect(await left()).toEqual([true, false]);
  // History cannot be edited, so its guard is off for this one statement.
  await t.owner.query(`alter table offer_event disable trigger user;
    update offer_event set recorded_at = now() - interval '2 years' where offer_id = '${offer.offerId}';
    alter table offer_event enable trigger user`);
  expect(await left()).toEqual([false, false]);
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

test("every notice the program sends has text in both languages", async () => {
  const folder = new URL("../src/", import.meta.url);
  const used = new Set<string>();
  for (const name of await readdir(folder, { recursive: true })) {
    if (!name.endsWith(".ts")) continue;
    const code = await readFile(new URL(name.replaceAll("\\", "/"), folder), "utf8");
    for (const [, template] of code.matchAll(/notify\(\s*[\w.]+,\s*[^,]+,\s*"\w+",\s*"(\w+)"/g)) used.add(template!);
  }
  expect(used.size).toBeGreaterThan(15);
  for (const template of used) expect(TEMPLATES).toContain(template);
  for (const template of TEMPLATES) {
    expect(noticeText(template, "hi")).toMatch(/[\u0900-\u097f]/);
    expect(noticeText(template, "en")).toMatch(/^[\x20-\x7e’]+$/);
  }
});

test("while the service is free no payment can be started", async () => {
  const person = await t.signIn("Free user");
  expect((await t.client().get("/plans")).body).toEqual({ free: true, items: [] });
  const plan = await admin.post("/staff/plans", {
    name: "Seller plus",
    pricePaise: 999_00,
    taxPercent: 18,
    days: 30,
    promises: { checkHours: 48 },
    refundTerms: "Full refund if a check takes more than 48 hours.",
  });
  expect((await person.post("/subscriptions", { planId: plan.body.id })).body.code).toBe("SWITCHED_OFF");
  const campaign = {
    offerId: plan.body.id,
    localities: [plan.body.id],
    budgetPaise: 100_00,
    startsAt: "2027-01-01T00:00:00Z",
    endsAt: "2027-02-01T00:00:00Z",
  };
  expect((await person.post("/campaigns", campaign)).body.code).toBe("SWITCHED_OFF");
});

test("when fees are on, a payment counts once and a missed promise is refunded without asking", async () => {
  await admin.put("/staff/features/platform_fee", { enabled: true, reason: "Testing the fee" });
  const [plan] = (await t.client().get("/plans")).body.items;
  expect(plan).toMatchObject({ pricePaise: 999_00, taxPaise: 179_82, totalPaise: 1178_82 });
  const seller = await t.signIn("Paying seller");
  const bought = (await seller.post("/subscriptions", { planId: plan.id })).body;

  const notice = (id: string, type: string, amountPaise = bought.totalPaise, secret = env.PAYMENT_SECRET!) => {
    const body = { id, type, reference: `ref-${bought.payment.id}`, ourId: bought.payment.id, amountPaise };
    const sign = createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
    return t.client().post("/payments/notices", body, { "x-signature": sign });
  };
  expect((await notice("e0", "payment.paid", bought.totalPaise, "x".repeat(32))).status).toBe(403);
  expect((await notice("e1", "payment.paid", 100)).status).toBe(400);
  await Promise.all([notice("e2", "payment.paid"), notice("e2", "payment.paid"), notice("e3", "payment.paid")]);
  await notice("e4", "payment.failed");
  const [invoice] = (await seller.get("/me/invoices")).body.items;
  expect(invoice).toMatchObject({ status: "paid", amountPaise: 1178_82, refunds: [] });
  expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{7}$/);

  const { offerId } = await make.live(seller, { terms: { tribalLand: "unknown" } });
  await clock.refundBrokenPromises(make.worker);
  expect((await seller.get("/me/invoices")).body.items[0].refunds).toEqual([]);
  await t.owner.query("update subscription set starts_at = now() - interval '4 days' where account_id = $1", [
    seller.id,
  ]);
  await t.owner.query("update offer_check set updated_at = now() - interval '3 days' where offer_id = $1", [offerId]);
  await clock.refundBrokenPromises(make.worker);
  await clock.refundBrokenPromises(make.worker);
  expect((await seller.get("/me/invoices")).body.items[0].refunds).toHaveLength(1);
  const more = await admin.post(`/staff/payments/${bought.payment.id}/refund`, {
    amountPaise: 100,
    reason: "One more refund",
  });
  expect(more.body.code).toBe("WRONG_STEP");
  expect((await seller.delete(`/subscriptions/${bought.id}`)).body.cancelledAt).toBeTruthy();
});

test("an advert is labelled, kept apart from results and never spends more than its budget", async () => {
  await admin.put("/staff/features/advertising", { enabled: true, reason: "Testing adverts" });
  const [reviewer] = await make.reviewers();
  const broker = await t.signIn("Advertiser");
  const { offerId, propertyId } = await make.live(broker, { property: await make.home(await make.spot("Saddu")) });
  const { id: localityId } = await make.place("Saddu");
  const made = await broker.post("/campaigns", {
    offerId,
    localities: [localityId],
    budgetPaise: 100_00,
    startsAt: new Date(Date.now() - 1000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await t.owner.query("update campaign set status = 'checking', budget_paise = 30 where id = $1", [made.body.id]);
  await reviewer.post(`/staff/campaigns/${made.body.id}/decision`, { approve: true, reason: "Advert is honest" });
  const look = async () => (await t.client().get(`/search?locality=${localityId}`)).body;
  const seen = await Promise.all(Array.from({ length: 8 }, look));
  const adverts = seen.filter((page) => page.advert);
  expect(adverts.length).toBeLessThanOrEqual(3);
  expect(adverts[0].advert).toMatchObject({ propertyId, label: "advert" });
  expect(seen.every((page) => page.total === 1)).toBe(true);
  for (let i = 0; i < 4; i++) await look();
  const { rows } = await t.owner.query("select spent_paise::int as spent from campaign where id = $1", [made.body.id]);
  expect(rows[0].spent).toBe(30);
});

test("a professional who pays us is disclosed before a request is made", async () => {
  const person = await t.signIn("Needs lawyer");
  await admin.post("/staff/professionals", {
    kind: "lawyer",
    name: "A. Verma",
    licence: "CG/1/2010",
    stateCode: "CG",
    paysUs: true,
    reason: "Licence seen",
  });
  const [lawyer] = (await t.client().get("/professionals?kind=lawyer")).body.items;
  expect(lawyer.paysUs).toBe(true);
  const ask = (understoodPayment: boolean) =>
    person.post("/referrals", { professionalId: lawyer.id, understoodPayment });
  expect((await ask(false)).body.code).toBe("DISCLOSURE_NEEDED");
  expect((await ask(true)).status).toBe(201);
});

test("notices can go only to real browser services", async () => {
  const person = await t.signIn("Browser");
  const add = (endpoint: string) =>
    person.post("/me/push-subscriptions", { endpoint, keys: { p256dh: "a", auth: "b" } });
  expect((await add("https://fcm.googleapis.com/fcm/send/x")).status).toBe(204);
  expect((await add("https://169.254.169.254/latest")).status).toBe(400);
  expect((await add("https://googleapis.com.evil.example/x")).status).toBe(400);
});
