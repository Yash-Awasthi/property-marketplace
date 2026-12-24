import { afterAll, beforeAll, expect, test } from "vitest";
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

const checkedSeller = async () => {
  const seller = await t.signIn("Seller");
  await make.verify(seller);
  return seller;
};
const report = (who: { post: Client["post"] }, more: object = {}) =>
  who.post("/complaints", {
    category: "fake_listing",
    subjectType: "offer",
    subjectId: crypto.randomUUID(),
    description: "This house does not exist",
    ...more,
  });
const hoursBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 3_600_000;

test("a visitor without an account can report and follow the report", async () => {
  const visitor = t.client();
  const made = await report(visitor);
  expect(made.status).toBe(201);
  expect(hoursBetween(made.body.createdAt, made.body.acknowledgeBy)).toBeCloseTo(48);
  expect(hoursBetween(made.body.createdAt, made.body.resolveBy)).toBeCloseTo(168);
  const seen = await t.client().get(`/complaints/${made.body.number}?code=${made.body.code}`);
  expect(seen.body.description).toBe("This house does not exist");
  expect((await t.client().get(`/complaints/${made.body.number}`)).status).toBe(404);
  expect((await t.client().get(`/complaints/${made.body.number}?code=wrong`)).status).toBe(404);
});

test("reports of intimate content or impersonation are due in two hours", async () => {
  for (const category of ["intimate_content", "impersonation"]) {
    const { body } = await report(t.client(), { category });
    expect(hoursBetween(body.createdAt, body.resolveBy)).toBeCloseTo(2);
    expect(hoursBetween(body.createdAt, body.acknowledgeBy)).toBeCloseTo(2);
  }
  expect((await report(t.client(), { category: "removal" })).status).toBe(400);
});

test("a report is answered and decided, and the first case in the queue is the most urgent", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Reporter");
  const { number } = (await report(person)).body;
  const urgent = (await report(person, { category: "impersonation" })).body.number;
  const queue = (await reviewer.get("/staff/queues/complaints")).body.items;
  const order = queue.map((item: { number: number }) => item.number);
  expect(order.indexOf(urgent)).toBeLessThan(order.indexOf(number));
  await reviewer.post(`/staff/complaints/${number}/reply`, { body: "We are looking at it" });
  await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "not_upheld", reason: "The house is real" });
  const seen = (await person.get(`/complaints/${number}`)).body;
  expect(seen).toMatchObject({ outcome: "not_upheld", canAppeal: true });
  expect(seen.replies.map((reply: { fromStaff: boolean }) => reply.fromStaff)).toEqual([true, true]);
  const again = await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "upheld", reason: "Changed" });
  expect(again.body.code).toBe("WRONG_STEP");
});

test("many reports do not remove an offer", async () => {
  const seller = await t.signIn("Targeted");
  const { offerId, propertyId } = await make.live(seller);
  await Promise.all(Array.from({ length: 12 }, () => report(t.client(), { subjectId: offerId })));
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
});

test("a removal can be appealed once, and only a different reviewer may decide it", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Removed");
  const { offerId } = await make.live(seller);
  await one.post(`/staff/offers/${offerId}/decision`, { action: "remove", reason: "Looks copied" });
  const appeal = await seller.post(`/offers/${offerId}/appeal`, { reason: "These are my own photos" });
  expect(appeal.status).toBe(201);
  expect((await seller.post(`/offers/${offerId}/appeal`, { reason: "Asking a second time" })).status).toBe(409);
  const path = `/staff/complaints/${appeal.body.number}/appeal-decision`;
  const decision = { outcome: "changed", reason: "Originals were shown" };
  expect((await one.post(path, decision)).body.code).toBe("SECOND_PERSON");
  expect((await two.post(path, decision)).status).toBe(200);
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("draft");
});

test("only the two people in a chat can report its messages, and the report names the chat", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await checkedSeller();
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Reporter");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  const conversationId = chat.body.id;
  const message = { id: crypto.randomUUID(), body: "Send 5000 first" };
  await seller.post(`/conversations/${conversationId}/messages`, message);

  const report = { category: "fraud", subjectType: "message", subjectId: message.id, description: "Asks for money" };
  const outsider = await t.signIn("Outsider");
  expect((await outsider.post("/complaints", report)).status).toBe(404);
  const made = await buyer.post("/complaints", report);
  expect(made.status).toBe(201);
  const seen = await reviewer!.get(`/staff/complaints/${made.body.number}`);
  expect(seen.body.conversationId).toBe(conversationId);
  expect((await reviewer!.get(`/staff/conversations/${conversationId}/messages`)).status).toBe(404);
});
