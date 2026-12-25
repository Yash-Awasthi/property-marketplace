import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { switches } from "../src/settings.ts";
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

test("with offices switched off the routes say so", async () => {
  switches.organisations = false;
  try {
    expect((await owner.get("/office")).body.code).toBe("SWITCHED_OFF");
  } finally {
    switches.organisations = true;
  }
});
