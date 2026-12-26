import { createHmac } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../src/clock.ts";
import { env } from "../src/env.ts";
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
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    endsAt: new Date(Date.now() + 9 * 86_400_000).toISOString(),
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
  expect((await seller.delete(`/subscriptions/${bought.id}`)).body.cancelledAt).toBeTruthy();
  // Neither cancelling nor a part that was given back before stands in the way of the rest.
  await admin.post(`/staff/payments/${bought.payment.id}/refund`, { amountPaise: 78_82, reason: "Out of goodwill" });
  await clock.refundBrokenPromises(make.worker);
  await clock.refundBrokenPromises(make.worker);
  const back = (await seller.get("/me/invoices")).body.items[0].refunds;
  expect(back.map((one: { amountPaise: number }) => one.amountPaise).sort()).toEqual([1100_00, 78_82].sort());
  const { rows: plans } = await t.owner.query("select ends_at <= now() as over from subscription where id = $1", [
    bought.id,
  ]);
  expect(plans).toEqual([{ over: true }]);
  const more = await admin.post(`/staff/payments/${bought.payment.id}/refund`, {
    amountPaise: 100,
    reason: "One more refund",
  });
  expect(more.body.code).toBe("WRONG_STEP");
});

test("a promise waits while the owner has to answer, and one refund that fails stops no other", async () => {
  const [plan] = (await t.client().get("/plans")).body.items;
  const days = (count: number) => `now() - interval '${count} days'`;
  const buy = async (name: string, role: "broker" | "owner") => {
    const person = await t.signIn(name);
    const { payment } = (await person.post("/subscriptions", { planId: plan.id })).body;
    await t.owner.query(
      "update payment set status = 'paid', paid_at = now(), provider_reference = $2, invoice_number = $2 where id = $1",
      [payment.id, `paid-${payment.id}`],
    );
    await t.owner.query(
      `update subscription set starts_at = ${days(9)}, ends_at = now() + interval '20 days' where account_id = $1`,
      [person.id],
    );
    const { offerId } = await make.live(person, {
      role,
      ...(role === "owner" && { terms: { tribalLand: "unknown" } }),
    });
    return { person, offerId, paymentId: payment.id as string };
  };
  const late = (offerId: string) =>
    t.owner.query(`update offer_check set updated_at = ${days(5)} where offer_id = $1`, [offerId]);
  const refunds = async (paymentId: string) =>
    (await t.owner.query("select 1 from refund where payment_id = $1", [paymentId])).rows.length;

  const broker = await buy("Broker who waits", "broker");
  const { rows } = await t.owner.query(
    `update authority set result = 'pending', created_at = ${days(5)}
     where offer_id = $1 and kind = 'owner_consent' returning granted_by`,
    [broker.offerId],
  );
  const consent = (grantedBy: string | null) =>
    t.owner.query("update authority set granted_by = $2 where offer_id = $1 and kind = 'owner_consent'", [
      broker.offerId,
      grantedBy,
    ]);
  await consent(null);
  expect(await make.evaluate(broker.offerId)).toBe("checking");
  await late(broker.offerId);
  await clock.refundBrokenPromises(make.worker);
  expect(await refunds(broker.paymentId)).toBe(0);

  // The owner said yes and proved the title, so now it is the turn of staff.
  await consent(rows[0].granted_by);
  await t.owner.query(`update authority set checked_at = ${days(5)} where offer_id = $1 and kind = 'title'`, [
    broker.offerId,
  ]);
  const other = await buy("Refund that fails", "owner");
  await late(other.offerId);
  await t.owner.query(`create function break_refund() returns trigger language plpgsql as $$
    begin raise exception 'no refund today'; end $$;
    create trigger break_refund before insert on refund for each row
      when (new.payment_id = '${other.paymentId}') execute function break_refund()`);
  await expect(clock.refundBrokenPromises(make.worker)).rejects.toThrow("1 plans could not be refunded");
  await t.owner.query("drop trigger break_refund on refund");
  expect(await refunds(broker.paymentId)).toBe(1);
  expect(await refunds(other.paymentId)).toBe(0);
  await clock.refundBrokenPromises(make.worker);
  expect(await refunds(other.paymentId)).toBe(1);
});

const BROWSER = { "user-agent": "Mozilla/5.0 (Linux; Android 14)" };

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
  const [page] = await Promise.all(Array.from({ length: 8 }, look));
  expect(page.advert).toMatchObject({ propertyId, label: "advert", advertiser: "Advertiser", why: "place" });
  expect(page.total).toBe(1);
  // Eight people at once, and money for three.
  const people = await Promise.all(Array.from({ length: 8 }, (_, i) => t.signIn(`Onlooker ${i}`)));
  const told = await Promise.all(
    people.map((who) => who.post(`/adverts/${made.body.id}/seen`, { token: page.advert.token }, BROWSER)),
  );
  expect(told.every((reply) => reply.status === 204)).toBe(true);
  expect((await look()).advert).toBeNull();
  const { rows } = await t.owner.query("select spent_paise::int as spent from campaign where id = $1", [made.body.id]);
  expect(rows[0].spent).toBe(30);
});
