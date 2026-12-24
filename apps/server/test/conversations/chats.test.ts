import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { processDocument } from "../../src/processing.ts";
import { notifyMessage } from "../../src/worker.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
let propertyId: string;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Chat Seller");
  ({ offerId, propertyId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const text = (body: string, id = crypto.randomUUID()) => ({ id, body });
const start = async (buyer: Client, body = "Is it still available?", offer = offerId) => {
  const reply = await buyer.post(`/offers/${offer}/conversations`, { message: text(body) });
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};
const messagesOf = async (who: Client, id: string, after = 0) =>
  (await who.get(`/conversations/${id}/messages?afterSequence=${after}`)).body.items;

/** Opens the live connection and remembers every event. */
async function live(who: Client | null, origin = env.SITE_URL) {
  const socket: WebSocket = await t.app.injectWS("/v1/live", {
    headers: { origin, ...(who && { cookie: `${SESSION_COOKIE}=${who.cookie}` }) },
  });
  // biome-ignore lint/suspicious/noExplicitAny: events are checked by the assertions
  const events: any[] = [];
  socket.on("message", (raw) => events.push(JSON.parse(raw.toString())));
  return {
    socket,
    events,
    send: (event: object) => socket.send(JSON.stringify(event)),
    wait: (type: string) =>
      expect.poll(() => events.find((event) => event.type === type), { timeout: 5000 }).toBeTruthy(),
    first: (type: string) => events.find((event) => event.type === type)?.data,
  };
}

const startChat = async (buyer: Client) => {
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  return chat.body.id as string;
};
async function chatFile(who: Client, data: Buffer) {
  const made = await who.post("/documents", { kind: "chat", bytes: data.length });
  await make.upload(who, "document", made.body.id, data);
  await processDocument(make.worker, made.body.id);
  return made.body.id as string;
}

test("a message sent again after a lost connection appears once", async () => {
  const buyer = await t.signIn("Buyer");
  const id = await start(buyer);
  const message = text("Can I come on Sunday?");
  const replies = await Promise.all([1, 2, 3, 4].map(() => buyer.post(`/conversations/${id}/messages`, message)));
  expect(new Set(replies.map((reply) => reply.body.sequence)).size).toBe(1);
  expect((await messagesOf(seller, id)).map((item: { body: string }) => item.body)).toEqual([
    "Is it still available?",
    "Can I come on Sunday?",
  ]);
  const stolen = await seller.post(`/conversations/${id}/messages`, message);
  expect(stolen.body.code).toBe("KEY_REUSED");
});

test("both people see one order when they type at the same time", async () => {
  const buyer = await t.signIn("Fast");
  const id = await start(buyer);
  await Promise.all(
    Array.from({ length: 24 }, (_, i) => (i % 2 ? buyer : seller).post(`/conversations/${id}/messages`, text(`m${i}`))),
  );
  const [a, b] = await Promise.all([messagesOf(buyer, id), messagesOf(seller, id)]);
  expect(a).toEqual(b);
  expect(a.map((item: { sequence: number }) => item.sequence)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
});

test("other people cannot read, write or list a chat", async () => {
  const buyer = await t.signIn("Insider");
  const id = await start(buyer);
  const other = await t.signIn("Outsider");
  const replies = await Promise.all([
    other.get(`/conversations/${id}`),
    other.get(`/conversations/${id}/messages`),
    other.post(`/conversations/${id}/messages`, text("hello")),
    other.put(`/conversations/${id}/read`, { sequence: 1 }),
    other.post(`/conversations/${id}/visits`, { startsAt: new Date(Date.now() + 7_200_000).toISOString() }),
  ]);
  expect(replies.map((reply) => reply.status)).toEqual([404, 404, 404, 404, 404]);
  expect((await other.get("/conversations")).body.items).toEqual([]);
});

test("the other person's number is never in a reply", async () => {
  const buyer = await t.signIn("Private");
  const id = await start(buyer);
  const replies = await Promise.all([
    buyer.get("/conversations"),
    buyer.get(`/conversations/${id}`),
    buyer.get(`/conversations/${id}/messages`),
    buyer.get(`/sellers/${seller.id}`),
    buyer.get(`/properties/${propertyId}`),
  ]);
  const all = JSON.stringify(replies.map((reply) => reply.body));
  expect(all).not.toContain(seller.phone.slice(3));
  expect(all).not.toContain("phoneHash");
});

test("live messages reach the other person, with a receipt and a warning", async () => {
  const buyer = await t.signIn("Live buyer");
  const id = await start(buyer);
  const [a, b] = await Promise.all([live(buyer), live(seller)]);
  const message = text("Send the gate pass fee first");
  a.send({ type: "message.send", conversationId: id, message });
  await a.wait("message.saved");
  expect(a.first("message.saved")).toMatchObject({ id: message.id, sequence: 2, warning: "fee_before_visit" });
  await b.wait("message.new");
  expect(b.first("message.new")).toEqual({ conversationId: id, sequence: 2 });
  b.send({ type: "conversation.read", conversationId: id, sequence: 99 });
  await a.wait("conversation.read");
  expect(a.first("conversation.read")).toEqual({ conversationId: id, readTo: 2 });
  a.socket.terminate();
  b.socket.terminate();
});

test("a live connection from another site or without sign-in can do nothing", async () => {
  await expect(live(seller, "https://evil.example")).rejects.toThrow();
  const visitor = await live(null);
  visitor.send({ type: "message.send", conversationId: crypto.randomUUID(), message: text("x") });
  await visitor.wait("error");
  expect(visitor.first("error").code).toBe("SIGN_IN");
  visitor.send({ type: "property.watch", propertyId });
  await seller.patch(`/offers/${offerId}`, { pricePaise: 46_00_000_00 });
  await visitor.wait("offer.changed");
  visitor.socket.terminate();
});

test("ending a session closes its live connection", async () => {
  const person = await t.signIn("Leaves");
  const connection = await live(person);
  await person.delete("/auth/sessions/current");
  await connection.wait("session.ended");
});

test("blocking stops messages, calls and visits from every offer", async () => {
  const buyer = await t.signIn("Blocked");
  const id = await start(buyer);
  await seller.put(`/me/blocks/${buyer.id}`);
  const later = new Date(Date.now() + 7_200_000).toISOString();
  const replies = await Promise.all([
    buyer.post(`/conversations/${id}/messages`, text("hello?")),
    buyer.post(`/conversations/${id}/visits`, { startsAt: later }),
    buyer.post(`/conversations/${id}/calls`, { medium: "browser_voice" }),
    buyer.post(`/offers/${offerId}/conversations`, { message: text("again") }),
  ]);
  expect(replies.map((reply) => reply.body.code)).toEqual(["BLOCKED", "BLOCKED", "BLOCKED", "BLOCKED"]);
  await seller.delete(`/me/blocks/${buyer.id}`);
  expect((await buyer.post(`/conversations/${id}/messages`, text("thanks"))).status).toBe(201);
});

test("a new account can start ten chats in a day", async () => {
  const buyer = await t.signIn("Too eager");
  const other = await t.signIn("Many offers");
  const { rows } = await t.owner.query(
    `with source as (select * from offer where id = $1), places as (
       insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
       select 'home', p.state_code, p.locality_id, p.typed_address, p.pin_code, p.latitude, p.longitude, 'map', 900
       from property p join source s on s.property_id = p.id cross join generate_series(1, 11) returning id)
     insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, authority_checked_at, rule_set_id, published_at, availability_confirmed_at)
     select places.id, $2, 'owner', 'sale', 'live', 100000, now(), source.rule_set_id, now(), now() from places, source returning id`,
    [offerId, other.id],
  );
  const statuses: number[] = [];
  for (const { id } of rows) {
    statuses.push((await buyer.post(`/offers/${id}/conversations`, { message: text("hi") })).status);
  }
  expect(statuses).toEqual([...Array(10).fill(201), 429]);
  await t.owner.query("update offer set status = 'closed' where seller_id = $1", [other.id]);
});

test("a file sent in a chat opens only for its two members, without the place it was taken", async () => {
  const buyer = await t.signIn("File Buyer");
  const outsider = await t.signIn("File Outsider");
  const chat = await startChat(buyer);
  const photo = await sharp(await picture())
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "21/1 15/1 0/1" } })
    .jpeg()
    .toBuffer();
  const documentId = await chatFile(seller, photo);
  expect((await buyer.get(`/documents/${documentId}/link`)).status).toBe(404);

  const message = { id: crypto.randomUUID(), body: "deed.jpg", documentId };
  expect((await seller.post(`/conversations/${chat}/messages`, message)).body.warning).toBe("file");
  expect((await outsider.get(`/documents/${documentId}/link`)).status).toBe(404);
  const link = await buyer.get(`/documents/${documentId}/link`);
  expect(link.status).toBe(200);
  const file = await buyer.get(link.body.url.replace("/v1", ""));
  expect((await sharp(file.body).metadata()).exif).toBeUndefined();
  // The link belongs to the person it was made for.
  expect((await outsider.get(link.body.url.replace("/v1", ""))).status).toBeGreaterThanOrEqual(400);
});

test("nobody can reach another person's paper by naming it in a message", async () => {
  const attacker = await t.signIn("Attacker");
  const chat = await startChat(attacker);
  const deed = await make.document(seller);
  const direct = { id: crypto.randomUUID(), body: "x", documentId: deed };
  expect((await attacker.post(`/conversations/${chat}/messages`, direct)).status).toBe(404);
  // Even a row written past the program's own check opens nothing.
  await t.owner.query(
    `insert into message (conversation_id, sequence, id, sender_id, kind, body, details)
     select $1, last_sequence + 1, gen_random_uuid(), $2, 'document', 'x', jsonb_build_object('documentId', $3::text) from conversation where id = $1`,
    [chat, attacker.id, deed],
  );
  expect((await attacker.get(`/documents/${deed}/link`)).status).toBe(404);
  await t.owner.query("update document set kind = 'chat' where id = $1", [deed]);
  expect((await attacker.get(`/documents/${deed}/link`)).status).toBe(404);
});

test("a frozen property takes no new contact, and old chats go on", async () => {
  const other = await t.signIn("Frozen seller");
  const made = await make.live(other);
  const early = await t.signIn("Early");
  const id = await start(early, "Hello", made.offerId);
  await t.owner.query("update property set status = 'frozen' where id = $1", [made.propertyId]);
  const late = await t.signIn("Late");
  const reply = await late.post(`/offers/${made.offerId}/conversations`, { message: text("Hello") });
  expect(reply.body.code).toBe("FROZEN");
  expect((await early.post(`/conversations/${id}/messages`, text("Still there?"))).status).toBe(201);
});

test("many unread messages make one notice, without their text", async () => {
  const buyer = await t.signIn("Notice buyer");
  const id = await start(buyer, "A private question");
  await buyer.post(`/conversations/${id}/messages`, text("Another"));
  for (const sequence of [1, 2, 2]) await notifyMessage(make.worker, { conversationId: id, sequence });
  const { rows } = await t.owner.query(
    "select channel, data::text as data from notification where dedupe_key = $1 order by channel",
    [`unread:${id}:0`],
  );
  expect(rows.map((row) => row.channel)).toEqual(["browser", "site"]);
  expect(JSON.stringify(rows)).not.toContain("private question");
});
