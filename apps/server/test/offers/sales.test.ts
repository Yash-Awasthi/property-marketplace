import { afterAll, beforeAll, expect, test } from "vitest";
import { endUnansweredSales, findFalseSales } from "../../src/clock.ts";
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

test("seven days of silence close no offer of another seller, who is asked whether it is still available", async () => {
  const sale = await brokerSale();
  await t.owner.query("update sale_report set answer_by = now() where id = $1", [sale.reportId]);
  await endUnansweredSales(make.worker);
  expect(await make.statusOf(sale.other!)).toBe("live");
  const { rows } = await t.owner.query("select answer from sale_report where id = $1", [sale.reportId]);
  expect(rows).toEqual([{ answer: "none" }]);
  const asked = await t.owner.query(
    "select data ->> 'offerId' as offer from notification where template = 'availability_ask' and data ->> 'offerId' = any($1)",
    [[sale.other, sale.offerId]],
  );
  expect(new Set(asked.rows.map((row) => row.offer))).toEqual(new Set([sale.other]));
  expect((await sale.owner.post(`/me/sale-reports/${sale.reportId}`, { answer: "yes" })).body.code).toBe("WRONG_STEP");
});

test("the third sale of a seller that owners denied goes to a reviewer, once", async () => {
  const [broker, owner] = [await t.signIn("Reports too much"), await t.signIn("Denies")];
  const { offerId } = await make.live(broker, { role: "broker" });
  const deny = (times: number) =>
    t.owner.query(
      `insert into sale_report (offer_id, reported_by, owner_id, reason, answer_by, answer, answered_at)
       select $1, $2, $3, 'sold', now(), 'no', now() from generate_series(1, $4::int)`,
      [offerId, broker.id, owner.id, times],
    );
  const cases = async () => {
    await findFalseSales(make.worker);
    const found = await t.owner.query("select 1 from fraud_signal where kind = 'false_sales' and account_id = $1", [
      broker.id,
    ]);
    return found.rowCount;
  };
  await deny(2);
  expect(await cases()).toBe(0);
  await deny(1);
  expect(await cases()).toBe(1);
  await deny(1);
  expect(await cases()).toBe(1);
});

test("a sale ends the old title and every yes built on it, and a rent of the old owner is hidden", async () => {
  const owner = await t.signIn("Sells for good");
  const { offerId, propertyId } = await make.live(owner);
  const rent = await make.live(owner, { propertyId, intent: "rent" });
  expect(rent.status).toBe("live");
  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect(await make.statusOf(rent.offerId)).toBe("checking");
  const { rows } = await t.owner.query(
    `select distinct a.result::text, a.note, a.sold_at is not null as sold
     from authority a join offer o on o.id = a.offer_id where o.property_id = $1`,
    [propertyId],
  );
  expect(rows).toEqual([{ result: "expired", note: "property_sold", sold: true }]);

  // A broker who asks the old owner gets no valid yes.
  const broker = await t.signIn("Asks the old owner");
  const asked = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    propertyId,
    terms: make.SALE,
  });
  await broker.post(`/offers/${asked.body.id}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  const request = (await owner.get("/me/consent-requests")).body.items.find(
    (item: { result: string }) => item.result === "pending",
  );
  const said = await owner.post(`/me/consent-requests/${request.id}`, { allow: true });
  expect(said.body.ownershipChecked).toBe(false);

  // The buyer lists with a paper of their own and disputes nothing.
  const buyer = await make.live(await t.signIn("Bought it"), { propertyId });
  expect(buyer.status).toBe("live");
});

test("a sale that fell through brings the old title back only through a reviewer, and not after 30 days", async () => {
  const owner = await t.signIn("Buyer ran away");
  const { offerId } = await make.live(owner);
  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect((await owner.post(`/offers/${offerId}/reopen`)).body.status).toBe("draft");
  expect((await owner.post(`/offers/${offerId}/submit`)).body.status).toBe("checking");
  const { rows } = await t.owner.query("select id, result::text, note from authority where offer_id = $1", [offerId]);
  expect(rows[0]).toMatchObject({ result: "pending", note: "sale_undone" });
  await make.decidePaper(rows[0].id);
  expect(await make.statusOf(offerId)).toBe("live");

  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  await t.owner.query("update authority set sold_at = now() - interval '31 days' where offer_id = $1", [offerId]);
  expect((await owner.post(`/offers/${offerId}/reopen`)).body.missing).toContain("authority");
});

/** Two people on one deed, both with an offer. */
async function couple() {
  const [first, second] = [await t.signIn("Husband"), await t.signIn("Wife")];
  const one = await make.live(first);
  const made = await second.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    propertyId: one.propertyId,
    terms: make.SALE,
  });
  const id = made.body.id as string;
  await make.verify(second);
  for (let i = 0; i < 3; i++) await make.photo(second, id);
  const documentId = await make.document(second);
  const paper = await second.post(`/offers/${id}/authority`, { kind: "title", documentId, joint: true });
  await second.post(`/offers/${id}/submit`);
  const [reviewer] = await make.reviewers();
  const { items } = (await reviewer.get("/staff/queues/authority")).body;
  expect(items.find((item: { id: string }) => item.id === paper.body.id)).toMatchObject({
    saysJoint: true,
    owners: ["Husband"],
  });
  const decided = await reviewer.post(`/staff/authority/${paper.body.id}/decision`, {
    result: "passed",
    reason: "Both names on the deed",
    joint: true,
  });
  expect(decided.body.status).toBe("live");
  return { first, second, propertyId: one.propertyId, firstOffer: one.offerId, secondOffer: id };
}

test("owners named on one deed are no dispute, and a third owner is", async () => {
  const { propertyId, firstOffer, secondOffer } = await couple();
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(false);
  for (const id of [firstOffer, secondOffer]) expect(await make.statusOf(id)).toBe("live");
  await make.live(await t.signIn("Claims it too"), { propertyId });
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(true);
});

test("when one of two owners marks it sold, the other is asked and nobody new makes contact until then", async () => {
  const { first, second, propertyId, firstOffer, secondOffer } = await couple();
  const said = await first.post(`/offers/${firstOffer}/close`, { reason: "sold" });
  expect(said.body).toEqual({ closed: [firstOffer], ownersMustConfirm: true });
  expect(await make.statusOf(secondOffer)).toBe("live");
  const buyer = await t.signIn("Comes too early");
  const early = await buyer.post(`/offers/${secondOffer}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it free?" },
  });
  expect(early.body.code).toBe("FROZEN");
  expect((await t.client().get(`/properties/${propertyId}`)).body.frozen).toBe(true);

  const [question] = (await second.get("/me/sale-reports")).body.items;
  expect((await second.post(`/me/sale-reports/${question.id}`, { answer: "yes" })).body).toEqual({
    closed: [secondOffer],
  });
  const { rows } = await t.owner.query(
    "select distinct a.result::text from authority a join offer o on o.id = a.offer_id where o.property_id = $1",
    [propertyId],
  );
  expect(rows).toEqual([{ result: "expired" }]);
});

test("another owner who does not answer keeps the offers, and contact opens again", async () => {
  const { first, second, firstOffer, secondOffer } = await couple();
  await first.post(`/offers/${firstOffer}/close`, { reason: "sold" });
  const [question] = (await second.get("/me/sale-reports")).body.items;
  await t.owner.query("update sale_report set answer_by = now() where id = $1", [question.id]);
  await endUnansweredSales(make.worker);
  expect(await make.statusOf(secondOffer)).toBe("live");
  const buyer = await t.signIn("Comes later");
  const contact = await buyer.post(`/offers/${secondOffer}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it free?" },
  });
  expect(contact.status).toBe(201);
});
