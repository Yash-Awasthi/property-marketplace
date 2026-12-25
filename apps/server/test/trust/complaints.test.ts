import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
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

const about = async (subjectId: string) =>
  (
    await t.owner.query(
      "select number::int, group_id, paged_at from complaint where subject_id = $1 and resolved_at is null order by resolve_by, number",
      [subjectId],
    )
  ).rows;

test("a signed-in reporter hears at once that the report arrived", async () => {
  const person = await t.signIn("Confirmed");
  const made = (await report(person)).body;
  expect(made).toMatchObject({ description: "This house does not exist", desk: "complaints" });
  expect(made.acknowledgedAt).toBeTruthy();
  const notices = (await person.get("/me/notifications")).body.items;
  expect(
    notices.filter((item: { template: string; data: { number?: number } }) => item.data.number === made.number),
  ).toMatchObject([{ template: "complaint_received" }]);
});

test("200 urgent reports about one property are limited, grouped and paged once", async () => {
  const subjectId = crypto.randomUUID();
  const more = { category: "intimate_content", subjectType: "property", subjectId };
  const made = await Promise.all(Array.from({ length: 200 }, () => report(t.client(), more)));
  expect(made.filter((reply) => reply.status === 201)).toHaveLength(30);
  expect(made.filter((reply) => reply.status === 429)).toHaveLength(170);

  const sent: string[] = [];
  const send = async (_to: string, text: string) => void sent.push(text);
  await clock.raiseLateComplaints(make.worker, send, "duty@example.test");
  await clock.raiseLateComplaints(make.worker, send, "duty@example.test");
  const rows = await about(subjectId);
  expect(rows.filter((row) => row.group_id === null)).toHaveLength(1);
  expect(rows.every((row) => row.paged_at)).toBe(true);
  expect(sent).toHaveLength(1);

  // Another kind of report about the same thing is not shut out.
  expect((await report(t.client(), { ...more, category: "privacy" })).status).toBe(201);
});

test("a wrong urgent mark is lowered with a reason, for the whole group if asked", async () => {
  const [reviewer] = await make.reviewers();
  const subjectId = crypto.randomUUID();
  const more = { category: "impersonation", subjectType: "property", subjectId };
  const first = (await report(t.client(), more)).body.number;
  await report(t.client(), more);
  const path = `/staff/complaints/${first}/lower`;
  expect((await reviewer.post(path, {})).status).toBe(400);
  const lowered = await reviewer.post(path, { reason: "Nothing is copied here", withGroup: true });
  expect(lowered.body.numbers).toHaveLength(2);
  const seen = (await reviewer.get(`/staff/complaints/${first}`)).body;
  expect(seen).toMatchObject({ desk: "complaints", urgentLoweredReason: "Nothing is copied here" });
  expect(hoursBetween(seen.createdAt, seen.resolveBy)).toBeCloseTo(168);
  expect((await reviewer.post(path, { reason: "A second time" })).body.code).toBe("WRONG_STEP");
});

test("one decision can close the same reports about one thing", async () => {
  const [reviewer] = await make.reviewers();
  const subjectId = crypto.randomUUID();
  const same = { subjectType: "property", subjectId };
  const first = (await report(t.client(), same)).body.number;
  await report(t.client(), same);
  const other = (await report(t.client(), { ...same, category: "privacy" })).body.number;
  const decided = await reviewer.post(`/staff/complaints/${first}/decision`, {
    outcome: "not_upheld",
    reason: "The house is real",
    withGroup: true,
  });
  expect(decided.body.numbers).toHaveLength(2);
  expect(await about(subjectId)).toMatchObject([{ number: other, group_id: null }]);
});

test("the reporter adds words and files until the decision", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Adds a file");
  const { number } = (await report(person)).body;
  const documentId = await make.document(person, "other");
  const path = `/complaints/${number}/additions`;
  expect((await person.post(path, { body: "Here is proof", documentIds: [documentId] })).status).toBe(201);
  const seen = (await person.get(`/complaints/${number}`)).body;
  expect(seen).toMatchObject({ canAdd: true, files: [{ documentId }] });
  expect(seen.replies).toMatchObject([{ body: "Here is proof", fromStaff: false }]);
  expect((await reviewer.get(`/staff/complaints/${number}`)).body.files).toMatchObject([{ documentId }]);

  const outsider = await t.signIn("Outsider");
  expect((await outsider.post(path, { body: "Not mine" })).status).toBe(404);
  const theirs = await make.document(outsider, "other");
  expect((await person.post(path, { documentIds: [theirs] })).status).toBe(404);

  const visitor = t.client();
  const made = (await report(visitor)).body;
  const own = `/complaints/${made.number}/additions`;
  expect((await visitor.post(own, { code: made.code, body: "One more thing" })).status).toBe(201);
  expect((await visitor.post(own, { code: made.code, documentIds: [documentId] })).body.code).toBe("SIGN_IN");
  expect((await visitor.post(own, { body: "No code" })).status).toBe(404);

  await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "not_upheld", reason: "The house is real" });
  expect((await person.post(path, { body: "Too late" })).body.code).toBe("WRONG_STEP");
});

test("a visitor is asked to sign in before reporting a message", async () => {
  const made = await report(t.client(), { subjectType: "message" });
  expect(made.status).toBe(401);
  expect(made.body.code).toBe("SIGN_IN");
});

test("a review can be reported and decided", async () => {
  const [reviewer] = await make.reviewers();
  const { number } = (await report(t.client(), { subjectType: "review" })).body;
  const decision = { outcome: "not_upheld", reason: "It is a fair review" };
  expect((await reviewer.post(`/staff/complaints/${number}/decision`, decision)).status).toBe(200);
});

test("a case that a colleague holds is not decided by somebody else", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Claimed");
  const { offerId } = await make.live(seller);
  const { number } = (await report(t.client())).body;
  const caseId = async () =>
    (await t.owner.query("select id from complaint where number = $1", [number])).rows[0].id as string;
  await one.post(`/staff/queues/complaints/${await caseId()}/claim`);
  const decision = { outcome: "not_upheld", reason: "The house is real" };
  expect((await two.post(`/staff/complaints/${number}/decision`, decision)).body.code).toBe("CLAIMED");
  expect((await one.post(`/staff/complaints/${number}/decision`, decision)).status).toBe(200);

  await one.post(`/staff/offers/${offerId}/decision`, { action: "remove", reason: "Looks copied" });
  const appeal = (await seller.post(`/offers/${offerId}/appeal`, { reason: "These are my own photos" })).body.number;
  const appealId = (await t.owner.query("select id from complaint where number = $1", [appeal])).rows[0].id;
  await one.post(`/staff/queues/appeals/${appealId}/claim`);
  const kept = { outcome: "kept", reason: "The photos are copied" };
  expect((await two.post(`/staff/complaints/${appeal}/appeal-decision`, kept)).body.code).toBe("CLAIMED");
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

test("whoever reported signed out adds words with the code after signing in, but no files", async () => {
  const [reviewer] = await make.reviewers();
  const { number, code } = (await report(t.client())).body;
  const person = await t.signIn("Signed in later");
  const path = `/complaints/${number}/additions`;
  expect((await person.post(path, { code, body: "I found the address" })).status).toBe(201);
  expect((await person.post(path, { body: "Without the code" })).status).toBe(404);
  const documentIds = [await make.document(person, "other")];
  expect((await person.post(path, { code, documentIds })).body.code).toBe("NOT_ALLOWED");
  const seen = (await person.get(`/complaints/${number}?code=${code}`)).body;
  expect(seen.replies).toMatchObject([{ body: "I found the address", fromStaff: false }]);
  await reviewer.post(`/staff/complaints/${number}/decision`, { outcome: "not_upheld", reason: "The house is real" });
  expect((await person.post(path, { code, body: "Too late" })).body.code).toBe("WRONG_STEP");
});
