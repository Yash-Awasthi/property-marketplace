import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, PDF } from "./make.ts";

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

test("a member can open no staff page, and support cannot open papers or chats", async () => {
  const member = await t.signIn("Member");
  const support = await t.signIn("Support");
  await t.makeStaff(support.id, "support");
  const gets = ["/staff/queues", "/staff/queues/offers", "/staff/audit", "/staff/state-rules", "/staff/complaints/1"];
  for (const path of gets) expect((await member.get(path)).status, path).toBe(403);
  const access = { subjectType: "document", subjectId: crypto.randomUUID(), reason: "I want to look at it" };
  for (const who of [member, support]) expect((await who.post("/staff/access", access)).status).toBe(403);
  expect((await support.get("/staff/queues/verifications")).status).toBe(403);
  expect((await support.get("/staff/queues/complaints")).status).toBe(200);
  expect((await support.get("/staff/queues/constructor")).status).toBe(404);
});

test("private papers open only for their owner or a reviewer with a recorded reason", async () => {
  const [reviewer] = await make.reviewers();
  const owner = await t.signIn("Paper owner");
  const other = await t.signIn("Curious");
  const id = await make.document(owner);
  const link = (await owner.get(`/documents/${id}/link`)).body.url.replace("/v1", "");
  expect((await owner.get(link)).body.equals(PDF)).toBe(true);
  expect((await other.get(link)).status).toBe(404);
  expect((await other.get(`/documents/${id}/link`)).status).toBe(404);
  expect((await reviewer.get(`/documents/${id}/link`)).status).toBe(404);
  await reviewer.post("/staff/access", { subjectType: "document", subjectId: id, reason: "Checking the sale deed" });
  expect((await reviewer.get(`/documents/${id}/link`)).status).toBe(200);
  const { rows } = await t.owner.query("select action, actor_id from audit_event where subject_id = $1 order by id", [
    id,
  ]);
  expect(rows.map((row) => row.action)).toEqual(["document.open", "access.open", "document.open"]);
  expect(rows[2].actor_id).toBe(reviewer.id);
});

test("a private chat opens for staff only with a named report", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Chat owner");
  const { offerId } = await make.live(seller);
  const buyer = await t.signIn("Chat buyer");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Hello" },
  });
  const path = `/staff/conversations/${chat.body.id}/messages`;
  expect((await reviewer.get(path)).status).toBe(404);
  const access = { subjectType: "conversation", subjectId: chat.body.id, reason: "Reported for a fee request" };
  expect((await reviewer.post("/staff/access", access)).status).toBe(400);
  const { number } = (await report(buyer, { category: "fraud" })).body;
  expect((await reviewer.post("/staff/access", { ...access, complaint: number })).status).toBe(201);
  expect((await reviewer.get(path)).body.items).toHaveLength(1);
  const send = await reviewer.post(`/conversations/${chat.body.id}/messages`, {
    id: crypto.randomUUID(),
    body: "As you",
  });
  expect(send.status).toBe(404);
});

test("reviewers cannot decide about themselves", async () => {
  const [, two] = await make.reviewers();
  const made = await two.post("/me/verifications", {
    kind: "identity",
    documentId: await make.document(two, "identity"),
  });
  const decision = await two.post(`/staff/verifications/${made.body.id}/decision`, {
    result: "passed",
    reason: "It is me",
  });
  expect(decision.status).toBe(403);
});

test("a ban needs two people, ends sessions and hides offers", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Banned");
  const { propertyId } = await make.live(seller);
  const asked = await one.post(`/staff/accounts/${seller.id}/action`, { action: "suspend", reason: "Forged papers" });
  expect((await seller.get("/me")).status).toBe(200);
  await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect((await seller.get("/me")).status).toBe(401);
  expect((await t.client().get(`/properties/${propertyId}`)).body.available).toBe(false);
  await t.client().post("/auth/codes", { contact: seller.phone });
  const back = await t.client().post("/auth/sessions", { contact: seller.phone, code: t.codeFor(seller.phone) });
  expect(back.body.code).toBe("ACCOUNT_CLOSED");
});

test("state rules change as new versions with a source and start date", async () => {
  const admin = await t.signIn("Admin");
  await t.makeStaff(admin.id, "admin");
  const { items } = (await admin.get("/staff/state-rules")).body;
  const rule = {
    stateCode: "OD",
    openToPublic: true,
    rules: items[0].rules,
    sources: [{ title: "Gazette", url: "https://example.in/act", checkedOn: "2026-12-01" }],
    reviewedBy: "A lawyer",
    effectiveFrom: "2026-01-01",
    reason: "First rules",
  };
  expect((await admin.post("/staff/state-rules", { ...rule, sources: [] })).status).toBe(400);
  expect((await admin.post("/staff/state-rules", rule)).body.version).toBe(1);
  expect((await admin.post("/staff/state-rules", { ...rule, effectiveFrom: "2099-01-01" })).body.version).toBe(2);
  const states = (await t.client().get("/states")).body.items;
  expect(states.find((state: { stateCode: string }) => state.stateCode === "OD").version).toBe(1);
  expect((await admin.get("/staff/audit?action=state_rules")).body.items).toHaveLength(2);
});

test("a correction to a public pin waits for a reviewer and stays in the history", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Corrector");
  const { propertyId } = await make.live(seller);
  const before = (await t.client().get(`/properties/${propertyId}`)).body.latitude;
  const asked = await seller.post(`/properties/${propertyId}/corrections`, {
    proposed: { latitude: before + 0.001 },
    reason: "The pin was on the neighbour's house",
  });
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBe(before);
  await reviewer.post(`/staff/corrections/${asked.body.id}/decision`, { result: "passed", reason: "Matches the map" });
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBeCloseTo(before + 0.001, 9);
  const { rows } = await t.owner.query("select changed_by from property_change where property_id = $1", [propertyId]);
  expect(rows[0].changed_by).toBe(reviewer.id);
});
