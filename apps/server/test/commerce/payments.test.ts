import { createHmac, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { type PaymentCompany, pickCompany, standIn, useCompany } from "../../src/payment-company.ts";
import { askPayments, comparePayments, endCampaigns, sendRefunds, splitTax } from "../../src/payments.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let planId: string;

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const row = async (text: string, values: unknown[] = []) => (await rows(text, values))[0];
const use = (script: Partial<PaymentCompany> = {}) => useCompany(standIn(script));
const BILL = { name: "Asha <Homes>", stateCode: "MH", taxNumber: "27ABCDE1234F1Z5" };

/** The body goes out with other spaces than we would write, as a real company's does. */
function notice(type: string, ourId: string, amountPaise: number, reference = `ref-${ourId}`, id = randomUUID()) {
  const text = JSON.stringify({ id, type, reference, ourId, amountPaise }, null, 3);
  const sign = createHmac("sha256", env.PAYMENT_SECRET!).update(text).digest("hex");
  return t.app.inject({
    method: "POST",
    url: "/v1/payments/notices",
    headers: { "content-type": "application/json", "x-signature": sign },
    payload: text,
  });
}

async function buy(name: string, pay = true) {
  const person = await t.signIn(name);
  const { id, payment } = (await person.post("/subscriptions", { planId })).body;
  if (pay) {
    expect((await person.post(`/payments/${payment.id}/page`, BILL)).status).toBe(200);
    expect((await notice("payment.paid", payment.id, 118_00)).statusCode).toBe(200);
  }
  return { person, subscriptionId: id as string, paymentId: payment.id as string };
}
const mine = async (person: Client) => (await person.get("/me/invoices")).body.items;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Admin");
  await t.makeStaff((admin as unknown as { id: string }).id, "admin");
  Object.assign(switches, { payments: true });
  use();
  for (const name of ["platform_fee", "advertising"]) {
    expect((await admin.put(`/staff/features/${name}`, { enabled: true, reason: "Testing money" })).status).toBe(200);
  }
  const plan = await admin.post("/staff/plans", {
    name: "Seller plus",
    pricePaise: 100_00,
    taxPercent: 18,
    days: 30,
    promises: {},
    refundTerms: "No refund after the first day.",
  });
  planId = plan.body.id;
});
afterEach(() => use());
afterAll(async () => {
  Object.assign(switches, { payments: false });
  useCompany(null);
  await t.stop();
});

test("the stand-in never runs in production, and payments need a company and a tax number", () => {
  expect(() => pickCompany({ NODE_ENV: "production", PAYMENT_COMPANY: "stand-in" }, false)).toThrow("stand-in");
  expect(() => pickCompany({ NODE_ENV: "production", PAYMENT_COMPANY: "x" }, true)).toThrow("TAX_NUMBER");
  expect(pickCompany({ NODE_ENV: "production" }, false)).toBeNull();
});

test("tax is split into halves at home and is one sum for another state", () => {
  expect(splitTax(118_00, 18, true)).toEqual({ netPaise: 100_00, centralPaise: 9_00, statePaise: 9_00, jointPaise: 0 });
  expect(splitTax(118_01, 18, false)).toEqual({ netPaise: 100_01, centralPaise: 0, statePaise: 0, jointPaise: 18_00 });
});

test("a plan begins when it is paid, and a second press makes no second order", async () => {
  const { person, subscriptionId, paymentId } = await buy("First buyer", false);
  const again = (await person.post("/subscriptions", { planId })).body;
  expect([again.id, again.payment.id]).toEqual([subscriptionId, paymentId]);
  await t.owner.query("update subscription set starts_at = now() - interval '9 days' where id = $1", [subscriptionId]);
  const page = await person.post(`/payments/${paymentId}/page`, BILL);
  expect(page.body.url).toContain(`back=${paymentId}`);
  expect((await person.post(`/payments/${paymentId}/refresh`, {})).body.status).toBe("pending");
  await notice("payment.paid", paymentId, 118_00);
  const dates = await row(
    "select extract(day from ends_at - starts_at)::int as days, starts_at > now() - interval '1 minute' as fresh from subscription where id = $1",
    [subscriptionId],
  );
  expect(dates).toEqual({ days: 30, fresh: true });
  expect((await person.post(`/payments/${paymentId}/page`, BILL)).body.code).toBe("WRONG_STEP");
  const stranger = await t.signIn("Stranger");
  expect((await stranger.get(`/me/invoices/${paymentId}/document`)).status).toBe(404);
  const paper = await person.get(`/me/invoices/${paymentId}/document`);
  const text = paper.body.toString();
  expect(text).toContain("Asha &#60;Homes&#62;");
  expect(text).toContain("IGST 18%");
  expect(text).not.toContain("CGST");
});

test("numbers of invoices follow each other without a gap, also when many arrive at once", async () => {
  const before = (await row("select coalesce(max(serial), 0) as last from tax_invoice where kind = 'invoice'")).last;
  const bought = await Promise.all(["A1", "A2", "A3", "A4"].map((name) => buy(name, false)));
  // One of them is refused in the middle: the wrong sum.
  const sums = [118_00, 118_00, 1, 118_00];
  await Promise.all(bought.map(({ paymentId }, i) => notice("payment.paid", paymentId, sums[i]!)));
  const serials = (
    await rows("select serial from tax_invoice where kind = 'invoice' and serial > $1 order by serial", [before])
  ).map((one) => one.serial);
  expect(serials).toEqual([before + 1, before + 2, before + 3]);
});

test("paid twice: the second sum goes back and gets no invoice", async () => {
  const { person, paymentId } = await buy("Twice");
  await Promise.all([
    notice("payment.paid", paymentId, 118_00, "other-ref"),
    notice("payment.paid", paymentId, 118_00, "other-ref"),
  ]);
  const items = await mine(person);
  expect(items).toHaveLength(2);
  const second = items.find((item: { twice: boolean }) => item.twice);
  expect(second).toMatchObject({ invoiceNumber: null, refunds: [{ amountPaise: 118_00, status: "approved" }] });
  expect((await person.get("/me/subscriptions")).body.items).toHaveLength(1);
});

test("a lost message is asked for, and a late one still counts", async () => {
  const lost = await buy("Lost message", false);
  await lost.person.post(`/payments/${lost.paymentId}/page`, BILL);
  const late = await buy("Late message", false);
  await late.person.post(`/payments/${late.paymentId}/page`, BILL);
  await t.owner.query("update payment set created_at = now() - interval '1 hour' where id = $1", [lost.paymentId]);
  use({
    payment: async (order) =>
      order.includes(lost.paymentId)
        ? { state: "paid", reference: "found-1", amountPaise: 118_00 }
        : { state: "waiting" },
  });
  await askPayments(make.worker);
  expect((await mine(lost.person))[0].status).toBe("paid");
  // The message then comes after all and changes nothing.
  await notice("payment.paid", lost.paymentId, 118_00, "found-1");
  expect(await mine(lost.person)).toHaveLength(1);
  await notice("payment.failed", late.paymentId, 118_00, "late-1");
  expect((await mine(late.person))[0].status).toBe("failed");
  await notice("payment.paid", late.paymentId, 118_00, "late-2");
  expect((await mine(late.person))[0].status).toBe("paid");
});

test("an order cancelled before the money came is paid back", async () => {
  const { person, subscriptionId, paymentId } = await buy("Changed mind", false);
  await person.delete(`/subscriptions/${subscriptionId}`);
  await notice("payment.paid", paymentId, 118_00);
  expect((await mine(person))[0].refunds).toMatchObject([{ amountPaise: 118_00 }]);
});

test("a refund that is refused is tried again with a new key, then a person decides", async () => {
  const { person, paymentId } = await buy("Wants it back");
  expect(
    (await admin.post(`/staff/payments/${paymentId}/refund`, { amountPaise: 59_00, reason: "Half of it back" })).status,
  ).toBe(201);
  const { id } = await row("select id from refund where payment_id = $1", [paymentId]);
  const keys: string[] = [];
  // Also when the switch for taking money is off.
  Object.assign(switches, { payments: false });
  try {
    use({
      refund: async (ask) => {
        if (ask.ourId === id) keys.push(ask.key);
        return { state: "failed", reference: null, reason: "Bank is closed" };
      },
    });
    for (let i = 0; i < 6; i++) {
      await t.owner.query("update refund set next_try_at = now() where id = $1", [id]);
      await sendRefunds(make.worker);
    }
  } finally {
    Object.assign(switches, { payments: true });
  }
  expect(new Set(keys).size).toBe(5);
  const stuck = (await admin.get("/staff/money")).body.refunds.find((one: { id: string }) => one.id === id);
  expect(stuck).toMatchObject({ status: "failed", lastError: "Bank is closed" });
  expect((await person.get("/staff/money")).status).toBe(403);

  use();
  await admin.post(`/staff/refunds/${id}/again`, { reason: "The bank is open again" });
  await sendRefunds(make.worker);
  expect((await row("select status from refund where id = $1", [id])).status).toBe("sent");
  await notice("refund.completed", id, 59_00, "back-1");
  await notice("refund.failed", id, 59_00, "back-1");
  expect((await mine(person))[0].refunds[0].status).toBe("completed");
  const note = await row(
    "select number, joint_paise::int as tax, total_paise::int as total from tax_invoice where refund_id = $1",
    [id],
  );
  expect(note).toMatchObject({ tax: 9_00, total: 59_00 });
  expect(note.number).toMatch(/^CRN-\d{4}-\d{7}$/);
});

test("a company that does not answer leaves everything as it was", async () => {
  const { person, paymentId } = await buy("Company down", false);
  const down = async () => {
    throw new Error("card 4111 is in this text");
  };
  use({ open: down, payment: down, refund: down, day: down });
  expect((await person.post(`/payments/${paymentId}/page`, BILL)).body.code).toBe("TRY_LATER");
  await sendRefunds(make.worker);
  await askPayments(make.worker);
  await expect(comparePayments(make.worker)).rejects.toThrow("no list");
  expect((await mine(person))[0].status).toBe("pending");
});

test("the daily comparison finds the one difference and nothing else", async () => {
  await t.owner.query("update payment set paid_at = paid_at - interval '30 days' where status = 'paid'");
  await t.owner.query(
    "update refund set completed_at = completed_at - interval '30 days' where completed_at is not null",
  );
  const one = await buy("Same on both sides");
  const two = await buy("Other sum there");
  await t.owner.query("update payment set paid_at = now() - interval '2 days' where id = any($1)", [
    [one.paymentId, two.paymentId],
  ]);
  const list = (paise: number) => async (day: string) => {
    const { yesterday } = await row(
      "select to_char((now() at time zone 'Asia/Kolkata')::date - 2, 'YYYY-MM-DD') as yesterday",
    );
    if (day !== yesterday) return [];
    const base = { kind: "payment", state: "paid" };
    return [
      { ...base, reference: `ref-${one.paymentId}`, amountPaise: 118_00 },
      { ...base, reference: `ref-${two.paymentId}`, amountPaise: paise },
      { ...base, reference: "never-heard", amountPaise: 5_00, state: "failed" },
    ];
  };
  use({ day: list(118_00) });
  await comparePayments(make.worker);
  expect((await admin.get("/staff/money")).body.differences).toEqual([]);
  use({ day: list(117_00) });
  await comparePayments(make.worker);
  await comparePayments(make.worker);
  const { differences } = (await admin.get("/staff/money")).body;
  expect(differences).toHaveLength(1);
  expect(differences[0]).toMatchObject({ kind: "other_amount", oursPaise: 118_00, theirsPaise: 117_00 });
  await admin.post(`/staff/payment-differences/${differences[0].id}/explain`, { reason: "The fee was taken off" });
  expect((await admin.get("/staff/money")).body.differences).toEqual([]);
});

async function advert(name: string) {
  const person = await t.signIn(name);
  const { offerId } = await make.live(person);
  const { id: localityId } = await make.place("Saddu");
  const made = await person.post("/campaigns", {
    offerId,
    localities: [localityId],
    budgetPaise: 500_00,
    startsAt: new Date(Date.now() - 1000).toISOString(),
    endsAt: new Date(Date.now() + 86_400_000).toISOString(),
  });
  await notice("payment.paid", made.body.payment.id, 500_00);
  return { person, id: made.body.id as string };
}

test("a refused advert gives all back, an ended one what it did not use", async () => {
  const [reviewer] = await make.reviewers();
  const refused = await advert("Refused advert");
  await reviewer.post(`/staff/campaigns/${refused.id}/decision`, {
    approve: false,
    reason: "The picture is not of it",
  });
  expect((await mine(refused.person))[0].refunds).toMatchObject([{ amountPaise: 500_00 }]);

  const ended = await advert("Ended advert");
  await reviewer.post(`/staff/campaigns/${ended.id}/decision`, { approve: true, reason: "Advert is honest" });
  await t.owner.query("update campaign set spent_paise = 12000 where id = $1", [ended.id]);
  await ended.person.patch(`/campaigns/${ended.id}`, { status: "ended" });
  expect((await mine(ended.person))[0].refunds).toMatchObject([{ amountPaise: 380_00 }]);

  const over = await advert("Time is over");
  await t.owner.query(
    "update campaign set starts_at = now() - interval '3 days', ends_at = now() - interval '1 day' where id = $1",
    [over.id],
  );
  await endCampaigns(make.worker);
  await endCampaigns(make.worker);
  expect((await mine(over.person))[0].refunds).toMatchObject([{ amountPaise: 500_00 }]);
});

test("what is bought changes neither the order of results nor the checks", async () => {
  const sellers = [];
  for (const name of ["Seller one", "Seller two", "Seller three"]) {
    const person = await t.signIn(name);
    sellers.push({ person, ...(await make.live(person)) });
  }
  const state = async () => ({
    order: (await t.client().get("/search?limit=20")).body.items.map((item: { id: string }) => item.id),
    checks: await rows("select offer_id, kind, result from offer_check order by offer_id, kind"),
    offers: await rows("select id, status from offer order by id"),
  });
  const before = await state();
  expect(before.order.length).toBeGreaterThanOrEqual(3);
  const last = sellers[0]!.person;
  const { payment } = (await last.post("/subscriptions", { planId })).body;
  await notice("payment.paid", payment.id, 118_00);
  expect(await state()).toEqual(before);
});
