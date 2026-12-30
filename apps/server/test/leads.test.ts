import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connect, type Db } from "../src/db.ts";
import { env } from "../src/env.ts";
import { countAnswers, remindLeads } from "../src/modules/leads.ts";
import { settings } from "../src/settings.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let worker: Db;
type SignedIn = Awaited<ReturnType<Test["signIn"]>>;
let owner: SignedIn;
let helper: SignedIn;
let buyer: SignedIn;
let other: SignedIn;
let offerId: string;
let propertyId: string;
let chatId: string;
let otherChat: string;

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const row = async (text: string, values: unknown[] = []) => (await rows(text, values))[0];
const lead = (id: string) => row("select state, by_hand, closed_reason from lead where conversation_id = $1", [id]);
const write = (who: Client, chat: string, body: string) =>
  who.post(`/conversations/${chat}/messages`, { id: randomUUID(), body });
const list = async (who: Client, query = "") => (await who.get(`/leads${query}`)).body;
const ids = async (who: Client, query = "") => (await list(who, query)).items.map((item: { id: string }) => item.id);

async function ask(who: Client, offer: string) {
  const started = await who.post(`/offers/${offer}/conversations`, {
    message: { id: randomUUID(), body: "Is it free? The gate is blue" },
  });
  expect(started.status).toBe(201);
  return started.body.id as string;
}

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  worker = connect(env.WORKER_DATABASE_URL, 4);
  owner = await t.signIn("Office owner");
  helper = await t.signIn("Helper");
  buyer = await t.signIn("Buyer");
  other = await t.signIn("Second buyer");
  // As a name kept from before names were checked.
  await t.owner.query("update account set display_name = '=HYPERLINK(1) 9826012345' where id = $1", [buyer.id]);
  for (const who of [owner, helper, buyer, other]) await make.verify(who);
  expect((await owner.post("/office", { name: "Shree Homes", kind: "builder" })).status).toBe(201);
  const invited = await owner.post("/office/invites", { contact: helper.phone, mayChat: false });
  expect((await helper.post(`/me/office-invites/${invited.body.id}`, { answer: "yes" })).status).toBe(204);
  ({ offerId, propertyId } = await make.live(owner, { role: "builder" }));
  chatId = await ask(buyer, offerId);
  otherChat = await ask(other, offerId);
});
afterAll(async () => {
  await make.stop();
  await worker.destroy();
  await t.stop();
});

test("a new chat is a new enquiry that waits, the oldest first and paged", async () => {
  expect(await lead(chatId)).toEqual({ state: "new", by_hand: false, closed_reason: null });
  const first = await list(owner, "?waits=1&limit=1");
  expect(first).toMatchObject({ waiting: 2, items: [{ id: chatId, waits: true, state: "new", notes: 0 }] });
  expect(await ids(owner, `?waits=1&limit=1&after=${encodeURIComponent(first.next)}`)).toEqual([otherChat]);
  expect(await ids(owner, "?state=answered")).toEqual([]);
});

test("a member without the right sees and changes nothing", async () => {
  expect((await list(helper)).items).toEqual([]);
  for (const reply of [
    await helper.get(`/leads/${chatId}/notes`),
    await helper.put(`/leads/${chatId}/state`, { state: "price" }),
    await helper.post(`/leads/${chatId}/notes`, { body: "Mine" }),
  ]) {
    expect(reply.status).toBe(404);
  }
  expect((await helper.get("/me/results")).body.total).toEqual({ views: 0, saves: 0, contacts: 0, visits: 0 });
  expect((await helper.get(`/me/results/${offerId}`)).body.code).toBe("OFFICE_RIGHT");
  expect((await buyer.get(`/me/results/${offerId}`)).status).toBe(404);
  expect((await owner.patch(`/office/members/${helper.id}`, { mayChat: true })).status).toBe(204);
  expect(await ids(helper)).toEqual([chatId, otherChat]);
  expect((await list(helper, `?responsible=${owner.id}`)).people).toEqual([{ id: owner.id, name: "Office owner" }]);
  expect(await ids(helper, `?responsible=${helper.id}`)).toEqual([]);
});

test("an answer of a colleague and a visit move the state", async () => {
  expect((await write(helper, chatId, "It is free")).status).toBe(201);
  expect((await lead(chatId)).state).toBe("answered");
  expect(await ids(owner, "?waits=1")).toEqual([otherChat]);
  const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const visit = await buyer.post(`/conversations/${chatId}/visits`, { startsAt });
  expect((await lead(chatId)).state).toBe("visit");
  expect((await owner.post(`/visits/${visit.body.id}/confirm`)).status).toBe(200);
  expect((await row("select sum(visits)::int as n from offer_day where offer_id = $1", [offerId])).n).toBe(1);
});

test("notes stay on the seller's side, and the buyer can see nothing", async () => {
  const note = await helper.post(`/leads/${chatId}/notes`, { body: "Offers 40 lakh" });
  expect(note.status).toBe(201);
  expect((await owner.get(`/leads/${chatId}/notes`)).body.items).toMatchObject([
    { id: note.body.id, body: "Offers 40 lakh", author: "Helper" },
  ]);
  expect((await list(buyer)).items).toEqual([]);
  for (const reply of [
    await buyer.get(`/leads/${chatId}/notes`),
    await buyer.put(`/leads/${chatId}/state`, { state: "price" }),
    await buyer.post(`/leads/${chatId}/notes`, { body: "Mine" }),
    await buyer.post(`/leads/notes/${note.body.id}/done`),
    await buyer.delete(`/leads/notes/${note.body.id}`),
  ]) {
    expect(reply.status).toBe(404);
  }
  for (const url of [`/conversations/${chatId}`, `/conversations/${chatId}/messages`, "/conversations"]) {
    expect(JSON.stringify((await buyer.get(url)).body)).not.toContain("40 lakh");
  }
  expect((await buyer.get("/leads/export")).body.toString()).not.toContain("Office owner");
});

test("a reminder is sent once, to who wrote it", async () => {
  const past = await owner.post(`/leads/${chatId}/notes`, { body: "x", remindAt: new Date(0).toISOString() });
  expect(past.body.problems.remindAt.code).toBe("time_past");
  const remindAt = new Date(Date.now() + 3_600_000).toISOString();
  const note = await helper.post(`/leads/${chatId}/notes`, { body: "Call back", remindAt });
  const sent = () => rows("select account_id from notification where template = 'lead_reminder' and channel = 'site'");
  await remindLeads(worker);
  expect(await sent()).toEqual([]);
  await t.owner.query("update lead_note set remind_at = now() - interval '1 minute' where id = $1", [note.body.id]);
  await remindLeads(worker);
  await remindLeads(worker);
  expect(await sent()).toEqual([{ account_id: helper.id }]);
});

test("a state chosen by hand is kept, and the worker fills and closes the others", async () => {
  expect((await owner.put(`/leads/${chatId}/state`, { state: "closed" })).body.problems.closedReason.code).toBe(
    "reason_needed",
  );
  expect((await owner.put(`/leads/${chatId}/state`, { state: "price" })).status).toBe(200);
  await write(owner, chatId, "Let us talk");
  expect(await lead(chatId)).toEqual({ state: "price", by_hand: true, closed_reason: null });

  await t.owner.query("delete from lead where conversation_id = $1", [otherChat]);
  await remindLeads(worker);
  expect((await lead(otherChat)).state).toBe("new");
  await t.owner.query("update offer set status = 'closed', closed_reason = 'sold' where id = $1", [offerId]);
  await remindLeads(worker);
  expect(await lead(otherChat)).toEqual({ state: "closed", by_hand: false, closed_reason: "sold" });
  expect((await lead(chatId)).state).toBe("price");
  expect(await ids(owner, "?waits=1")).toEqual([]);
  await t.owner.query("update offer set status = 'live', closed_reason = null where id = $1", [offerId]);
});

test("saves count once a day and never for the seller's side, and the results match the tables", async () => {
  for (const who of [buyer, other, owner, helper]) expect((await who.put(`/me/saved/${propertyId}`)).status).toBe(204);
  await buyer.delete(`/me/saved/${propertyId}`);
  await buyer.put(`/me/saved/${propertyId}`);
  const kept = await row(
    `select sum(views)::int as views, sum(saves)::int as saves, sum(contacts)::int as contacts,
       sum(visits)::int as visits from offer_day where offer_id = $1`,
    [offerId],
  );
  expect(kept).toMatchObject({ saves: 2, contacts: 2, visits: 1 });
  const one = (await owner.get(`/me/results/${offerId}`)).body;
  expect(one.total).toEqual(kept);
  expect(one.weeks).toHaveLength(12);
  expect(one.weeks[11]).toMatchObject({ saves: 2, contacts: 2, visits: 1 });
  expect((await owner.get("/me/results")).body.total).toEqual(kept);
  expect((await owner.patch(`/office/members/${helper.id}`, { mayNumbers: true })).status).toBe(204);
  expect((await helper.get("/me/results")).body.total).toEqual(kept);
});

test("the export has no numbers or words of a chat, and no cell becomes a formula", async () => {
  const reply = await owner.get("/leads/export");
  expect(reply.headers["content-type"]).toContain("text/csv");
  const text = reply.body.toString();
  expect(text).toContain(`"'=HYPERLINK(1) ..."`);
  expect(text).not.toContain("9826012345");
  expect(text).not.toContain("gate is blue");
  expect(text).not.toContain("Is it free");
  expect(text).not.toContain(owner.phone);
  expect(text.trim().split("\r\n")).toHaveLength(3);
});

test("the time to the first answer is counted and shown only when good", async () => {
  const least = settings.answers.leastEnquiries;
  const shown = async () => ({
    page: (await buyer.get(`/sellers/${owner.id}`)).body.answerMinutes,
    beside: (await buyer.get(`/properties/${propertyId}`)).body.sellers[0].answerMinutes,
  });
  await t.owner.query(
    "update message set sent_at = sent_at - interval '10 minutes' where conversation_id = $1 and sequence = 1",
    [chatId],
  );
  await countAnswers(worker);
  // The other chat is still young and unanswered.
  expect(await row("select first_messages, answered, middle_minutes from seller_answer")).toEqual({
    first_messages: 1,
    answered: 1,
    middle_minutes: 10,
  });
  expect(await shown()).toEqual({ page: null, beside: null });
  Object.assign(settings.answers, { leastEnquiries: 1 });
  try {
    expect(await shown()).toEqual({ page: 10, beside: 10 });
    await t.owner.query(
      "update message set sent_at = now() - interval '1 day' where conversation_id = $1 and sequence = 1",
      [otherChat],
    );
    await countAnswers(worker);
    expect(await shown()).toEqual({ page: null, beside: null });
  } finally {
    Object.assign(settings.answers, { leastEnquiries: least });
  }
});

test("the dates in the export are those of India", async () => {
  await t.owner.query("update conversation set created_at = $2, last_message_at = $3 where id = $1", [
    chatId,
    "2026-03-04T20:30:00Z",
    "2026-03-05T18:29:00Z",
  ]);
  const text = (await owner.get("/leads/export")).body.toString();
  expect(text).toContain('"2026-03-05","2026-03-05"');
});

test("a colleague plans no visit with a buyer who blocked the seller", async () => {
  await buyer.put(`/me/blocks/${owner.id}`);
  const startsAt = new Date(Date.now() + 86_400_000).toISOString();
  expect((await helper.post(`/conversations/${chatId}/visits`, { startsAt })).body.code).toBe("BLOCKED");
  await buyer.delete(`/me/blocks/${owner.id}`);
  const visit = await buyer.post(`/conversations/${chatId}/visits`, { startsAt });
  expect(visit.status).toBe(201);
  // As a block of the moment before the answer.
  await t.owner.query("insert into account_block (blocker_id, blocked_id) values ($1, $2)", [buyer.id, owner.id]);
  expect((await helper.post(`/visits/${visit.body.id}/confirm`)).body.code).toBe("BLOCKED");
  expect((await helper.post(`/visits/${visit.body.id}/change`, { startsAt })).body.code).toBe("BLOCKED");
  await buyer.delete(`/me/blocks/${owner.id}`);
  expect((await helper.post(`/visits/${visit.body.id}/confirm`)).status).toBe(200);
});
