import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { lastText } from "../src/sms.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
type SignedIn = Awaited<ReturnType<Test["signIn"]>>;
let owner: SignedIn;
let helper: SignedIn;
let buyer: SignedIn;
let offerId: string;
let chatId: string;
let visitId: string;

const officeOf = async (who: Client) => (await who.get("/office")).body;
const row = async (text: string, values: unknown[]) => (await t.owner.query(text, values)).rows[0];

async function join(contact: string, who: Client, more: object = {}) {
  const invited = await owner.post("/office/invites", { contact, ...more });
  expect(invited.status).toBe(201);
  const { items } = (await who.get("/me/office-invites")).body;
  expect(items).toMatchObject([{ id: invited.body.id, office: "Shree Homes" }]);
  return who.post(`/me/office-invites/${invited.body.id}`, { answer: "yes" });
}
const write = (who: Client, body: string) => who.post(`/conversations/${chatId}/messages`, { id: randomUUID(), body });

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  owner = await t.signIn("Office owner");
  helper = await t.signIn("Helper");
  buyer = await t.signIn("Buyer");
  for (const who of [owner, helper]) await make.verify(who);
  expect((await owner.post("/office", { name: "Shree Homes", kind: "builder" })).status).toBe(201);
  ({ offerId } = await make.live(owner, { role: "builder" }));
  const started = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: randomUUID(), body: "Is it free?" },
  });
  chatId = started.body.id;
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

test("a listing of a builder and its chat belong to the office", async () => {
  const { office } = await officeOf(owner);
  expect((await row("select organisation_id from offer where id = $1", [offerId])).organisation_id).toBe(office.id);
  expect((await row("select organisation_id from conversation where id = $1", [chatId])).organisation_id).toBe(
    office.id,
  );
  expect((await helper.get(`/offers/${offerId}`)).status).toBe(404);
  expect((await helper.get(`/conversations/${chatId}`)).status).toBe(404);
});

test("only the invited person can join, and each right opens its part", async () => {
  expect((await join(helper.phone, helper, { mayChat: false })).status).toBe(204);
  expect((await helper.get(`/offers/${offerId}`)).body).toMatchObject({ id: offerId, sellerName: "Office owner" });
  expect((await helper.get("/me/offers")).body.items).toHaveLength(1);
  expect((await helper.get("/me/offers?whose=own")).body.items).toHaveLength(0);
  expect((await helper.get(`/conversations/${chatId}`)).status).toBe(404);
  expect((await write(helper, "Not mine to answer")).status).toBe(404);

  const me = helper.id;
  expect((await owner.patch(`/office/members/${me}`, { mayChat: true, mayList: false })).status).toBe(204);
  expect((await helper.get(`/offers/${offerId}`)).status).toBe(404);
  expect((await write(helper, "It is free")).status).toBe(201);
  expect((await helper.get("/conversations")).body.items.map((chat: { id: string }) => chat.id)).toEqual([chatId]);

  const { items } = (await buyer.get(`/conversations/${chatId}/messages`)).body;
  expect(items.map((message: { senderName: string }) => message.senderName)).toEqual(["Buyer", "Helper"]);
});

test("a member changes no rights, invites nobody and does not take the seller's calls", async () => {
  const me = helper.id;
  for (const refused of [
    await helper.patch(`/office/members/${me}`, { mayNumbers: true }),
    await helper.post("/office/invites", { contact: "9826012345" }),
    await helper.delete(`/office/members/${owner.id}`),
  ]) {
    expect(refused.body.code).toBe("OFFICE_RIGHT");
  }
  expect((await helper.put(`/conversations/${chatId}/call-permission`, { allow: true })).body.code).toBe("NOT_ALLOWED");
  expect((await owner.patch(`/office/members/${owner.id}`, { role: "member" })).body.code).toBe("LAST_OWNER");
  expect((await buyer.get("/office")).body).toEqual({ office: null });
});

test("a visit that a colleague asked for waits for the buyer", async () => {
  const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const visit = await helper.post(`/conversations/${chatId}/visits`, { startsAt });
  expect(visit.status).toBe(201);
  expect((await owner.post(`/visits/${visit.body.id}/confirm`)).body.code).toBe("WRONG_STEP");
  expect((await buyer.post(`/visits/${visit.body.id}/confirm`)).body.status).toBe("confirmed");
  visitId = visit.body.id;
  await t.owner.query("update visit set starts_at = now() - interval '1 minute' where id = $1", [visitId]);
  await buyer.post(`/visits/${visitId}/complete`);
  expect((await owner.post(`/visits/${visitId}/complete`)).body.status).toBe("completed");
});

test("a colleague sees the name of the seller and of the office in the preview", async () => {
  await owner.patch(`/office/members/${helper.id}`, { mayList: true });
  const [seen] = (await helper.get(`/offers/${offerId}/preview`)).body.sellers;
  expect(seen).toMatchObject({ sellerId: owner.id, name: "Office owner" });
  expect(seen).toHaveProperty("office");
  await owner.patch(`/office/members/${helper.id}`, { mayList: false });
});

test("a listing goes to a colleague with its chats, and a block of the buyer goes along", async () => {
  const [from, to] = [owner.id, helper.id];
  expect((await owner.post(`/offers/${offerId}/hand-over`, { to })).body.problems.to.code).toBe("wrong_choice");
  await owner.patch(`/office/members/${to}`, { mayList: true });
  await buyer.put(`/me/blocks/${from}`);
  expect((await owner.post(`/offers/${offerId}/hand-over`, { to })).status).toBe(204);
  expect((await row("select seller_id from offer where id = $1", [offerId])).seller_id).toBe(to);
  expect((await write(helper, "Hello again")).body.code).toBe("BLOCKED");
  for (const seller of [from, to]) await buyer.delete(`/me/blocks/${seller}`);
  expect((await write(helper, "Hello again")).status).toBe(201);
});

test("a review after the hand-over is about the seller who met the buyer", async () => {
  await make.verify(buyer);
  const review = { rating: 4, body: "Showed us everything." };
  expect((await helper.post(`/visits/${visitId}/review`, review)).body.code).toBe("NOT_ALLOWED");
  expect((await owner.post(`/visits/${visitId}/review`, review)).status).toBe(201);
  const written = await buyer.post(`/visits/${visitId}/review`, review);
  expect(written.status).toBe(201);
  expect((await row("select subject_id from review where id = $1", [written.body.id])).subject_id).toBe(owner.id);
});

test("a member who left can open nothing, and the office keeps all of it", async () => {
  const gone = helper.id;
  expect((await helper.delete(`/office/members/${gone}`)).status).toBe(204);
  for (const path of [`/offers/${offerId}`, `/conversations/${chatId}`, `/conversations/${chatId}/messages`]) {
    expect((await helper.get(path)).status).toBe(404);
  }
  expect((await write(helper, "Still here?")).status).toBe(404);
  expect((await helper.get("/me/offers")).body.items).toEqual([]);
  expect((await helper.get("/conversations")).body.items).toEqual([]);
  expect((await helper.get("/office")).body).toEqual({ office: null });

  expect((await row("select seller_id from offer where id = $1", [offerId])).seller_id).toBe(owner.id);
  expect((await owner.get(`/conversations/${chatId}`)).status).toBe(200);
  expect((await write(owner, "I answer from now on")).status).toBe(201);
});

test("the last person closes the office and keeps the own listings", async () => {
  await owner.delete(`/office/members/${owner.id}`);
  expect((await owner.get("/office")).body).toEqual({ office: null });
  const left = await row("select seller_id, organisation_id from offer where id = $1", [offerId]);
  expect(left).toEqual({ seller_id: owner.id, organisation_id: null });
  expect((await owner.get(`/conversations/${chatId}`)).status).toBe(200);
});

test("an invitation that is repeated with its key is sent once", async () => {
  const [boss, guest] = [await t.signIn("Repeating boss"), await t.signIn("Invited once")];
  await make.verify(boss);
  await boss.post("/office", { name: "Fourth Homes", kind: "builder" });
  const key = { "idempotency-key": "0198c0de-0000-7000-8000-000000000002" };
  const send = () => boss.post("/office/invites", { contact: guest.phone }, key);
  const first = await send();
  await expect.poll(() => lastText(guest.phone)).toContain("Fourth Homes");
  await t.client().post("/auth/codes", { contact: guest.phone });
  expect((await send()).body).toEqual(first.body);
  // It is sent behind the answer, so a second message would come a moment later.
  await new Promise((done) => setTimeout(done, 300));
  expect(lastText(guest.phone)).not.toContain("Fourth Homes");
});

test("an invitation holds only while its sender could send it, and brings back nobody who left", async () => {
  const [boss, manager, third] = [await t.signIn("Boss"), await t.signIn("Manager"), await t.signIn("Third")];
  for (const who of [boss, manager]) await make.verify(who);
  await boss.post("/office", { name: "Second Homes", kind: "builder" });
  const invites = async (who: Client) => (await who.get("/me/office-invites")).body.items;
  const invite = async (by: Client, who: SignedIn, role: string) =>
    (await by.post("/office/invites", { contact: who.phone, role })).body.id;
  const answer = (who: Client, id: string) => who.post(`/me/office-invites/${id}`, { answer: "yes" });
  expect((await answer(manager, await invite(boss, manager, "manager"))).status).toBe(204);

  const id = await invite(manager, third, "member");
  expect(await invites(third)).toHaveLength(1);
  await boss.patch(`/office/members/${manager.id}`, { role: "member" });
  expect(await invites(third)).toEqual([]);
  expect((await answer(third, id)).status).toBe(404);
  await boss.patch(`/office/members/${manager.id}`, { role: "manager" });
  expect(await invites(third)).toHaveLength(1);
  expect((await manager.delete(`/office/members/${manager.id}`)).status).toBe(204);
  expect(await row("select count(*)::int as open from organisation_invite where id = $1", [id])).toEqual({ open: 0 });

  const back = await invite(boss, manager, "member");
  await t.owner.query("update organisation_invite set created_at = now() - interval '1 day' where id = $1", [back]);
  expect(await invites(manager)).toEqual([]);
  expect((await answer(manager, back)).status).toBe(404);
  expect((await answer(manager, await invite(boss, manager, "member"))).status).toBe(204);
});

test("listings of a person who leaves go to somebody whose identity is checked", async () => {
  const [boss, plain, checked] = [await t.signIn("Chief"), await t.signIn("Unchecked"), await t.signIn("Checked")];
  for (const who of [boss, checked]) await make.verify(who);
  await boss.post("/office", { name: "Third Homes", kind: "builder" });
  const made = await make.live(boss, { role: "builder" });
  for (const [who, role] of [
    [plain, "manager"],
    [checked, "manager"],
  ] as const) {
    const { id } = (await boss.post("/office/invites", { contact: who.phone, role })).body;
    expect((await who.post(`/me/office-invites/${id}`, { answer: "yes" })).status).toBe(204);
  }
  expect((await boss.patch(`/office/members/${plain.id}`, { role: "owner" })).status).toBe(204);
  const path = `/office/members/${boss.id}`;
  expect((await boss.delete(`${path}?to=${plain.id}`)).body.code).toBe("IDENTITY_NEEDED");
  expect((await boss.delete(path)).status).toBe(204);
  expect((await row("select seller_id, status from offer where id = $1", [made.offerId])).seller_id).toBe(checked.id);
});
