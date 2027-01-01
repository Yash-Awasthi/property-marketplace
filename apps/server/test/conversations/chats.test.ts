import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { asAccount, sql } from "../../src/db.ts";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { chatPage } from "../../src/modules/conversations/chats.ts";
import { processDocument } from "../../src/processing.ts";
import { notifyMessage } from "../../src/worker.ts";
import { type Client, socketFrom, startTest, type Test } from "../help.ts";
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
  // biome-ignore lint/suspicious/noExplicitAny: events are checked by the assertions
  const events: any[] = [];
  const socket: WebSocket = await t.app.injectWS(
    "/v1/live",
    {
      headers: { origin, ...(who && { cookie: `${SESSION_COOKIE}=${who.cookie}` }) },
      socket: socketFrom(),
    },
    {
      onInit: (made: WebSocket) => made.on("message", (raw) => events.push(JSON.parse((raw as Buffer).toString()))),
    },
  );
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
  await seller.patch(`/offers/${offerId}`, { pricePaise: 46_00_000_00 }, await make.version(offerId));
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

/** Every page of a list, one after the other. */
async function pages(who: Client, url: string) {
  const items: { id: string; [key: string]: unknown }[] = [];
  let after = "";
  for (let count = 0; count < 100; count++) {
    const reply = await who.get(`${url}${url.includes("?") ? "&" : "?"}${after}`);
    expect(reply.status).toBe(200);
    items.push(...reply.body.items);
    if (!reply.body.next) return items;
    after = `after=${encodeURIComponent(reply.body.next)}`;
  }
  throw new Error("the list has no end");
}
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

test("500 chats and 300 offers are listed to the last one, in order, with filters", { timeout: 120_000 }, async () => {
  const busy = await t.signIn("Busy seller");
  const [asha, ravi, meena] = await Promise.all(["Asha Verma", "Ravi Kumar", "Meena Nair"].map((n) => t.signIn(n)));
  await t.owner.query(
    `with source as (select * from offer where id = $1), places as (
       insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
       select 'home', p.state_code, p.locality_id, 'House ' || n || ', Station Road', p.pin_code, p.latitude, p.longitude, 'map', 900
       from property p join source s on s.property_id = p.id cross join generate_series(1, 300) n returning id)
     insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, authority_checked_at, rule_set_id, published_at, availability_confirmed_at)
     select places.id, $2, 'owner', 'sale', 'live', 100000, now(), source.rule_set_id, now(), now() from places, source`,
    [offerId, busy.id],
  );
  // Seven chats share each time, so pages have to break ties.
  for (const [buyer, count] of [
    [asha!, 300],
    [ravi!, 195],
    [meena!, 5],
  ] as const) {
    await t.owner.query(
      `insert into conversation (offer_id, buyer_id, seller_id, last_message_at)
       select id, $2, $1, now() - make_interval(mins => (row_number() over (order by id))::int / 7)
       from offer where seller_id = $1 order by id limit $3`,
      [busy.id, buyer.id, count],
    );
  }
  await t.owner.query("update conversation set last_message_at = null where buyer_id = $1", [meena!.id]);
  await t.owner.query("analyze conversation");
  const inOrder = async (where = "true", values: unknown[] = []) =>
    ids(
      (
        await t.owner.query(
          `select id from conversation where seller_id = $1 and ${where} order by last_message_at desc nulls last, id`,
          [busy.id, ...values],
        )
      ).rows,
    );

  const all = await pages(busy, "/conversations");
  expect(all).toHaveLength(500);
  expect(ids(all)).toEqual(await inOrder());
  expect(ids(await pages(busy, "/conversations?q=meena&limit=2"))).toEqual(await inOrder("buyer_id = $2", [meena!.id]));
  expect(ids(await pages(busy, "/conversations?q=ravi%20K"))).toEqual(await inOrder("buyer_id = $2", [ravi!.id]));
  expect(ids(await pages(asha!, "/conversations?q=busy&limit=70"))).toHaveLength(300);
  expect((await busy.get("/conversations?q=%25")).body.items).toEqual([]);

  const one = all[0]!;
  const ofProperty = await pages(busy, `/conversations?property=${one.propertyId as string}&limit=1`);
  expect(ids(ofProperty)).toEqual(await inOrder("offer_id = $2", [one.offerId]));

  await t.owner.query("update offer set status = 'closed' where id = $1", [one.offerId]);
  await t.owner.query("update conversation set last_message_at = now() - interval '91 days' where offer_id = $1", [
    one.offerId,
  ]);
  const closed = await inOrder("offer_id = $2", [one.offerId]);
  expect(ids(await pages(busy, "/conversations?state=closed"))).toEqual(closed);
  expect(await pages(busy, "/conversations?state=open")).toHaveLength(500 - closed.length);
  expect((await busy.get("/conversations?after=nonsense")).status).toBe(400);

  const { rows } = await t.owner.query("select id from offer where seller_id = $1 order by updated_at desc, id", [
    busy.id,
  ]);
  const first = await busy.get("/me/offers");
  expect(first.body.items).toHaveLength(200);
  expect(first.body.next).toBeTruthy();
  expect(ids(await pages(busy, "/me/offers"))).toEqual(ids(rows));
  expect(ids(await pages(busy, "/me/offers?limit=7&state=closed"))).toEqual([one.offerId]);
  expect(ids(await pages(busy, `/me/offers?property=${one.propertyId as string}`))).toEqual([one.offerId]);
  expect(await pages(busy, "/me/offers?q=station%20road&limit=90")).toHaveLength(300);
  expect(await pages(busy, "/me/offers?q=shankar%20nagar")).toHaveLength(300);
  expect(await pages(busy, "/me/offers?q=nowhere")).toEqual([]);

  const plan = await asAccount(t.db, busy.id, async (trx) => {
    await sql`set local enable_seqscan = off`.execute(trx);
    await sql`set local enable_bitmapscan = off`.execute(trx);
    return sql`explain ${chatPage(busy.id, 101, {})}`.execute(trx);
  });
  expect(JSON.stringify(plan.rows)).toContain("conversation_seller_last");
});

test("the door number shows from the confirmed visit until 30 days after a completed one", async () => {
  await t.owner.query("update property set private_unit = 'B-204' where id = $1", [propertyId]);
  const buyer = await t.signIn("Visitor at the door");
  const id = await start(buyer);
  const door = async () => (await buyer.get(`/conversations/${id}`)).body.privateUnit;
  const { rows } = await t.owner.query(
    "insert into visit (conversation_id, starts_at, status, proposed_by) values ($1, now(), 'proposed', $2) returning id",
    [id, buyer.id],
  );
  const visit = (status: string, days: number) =>
    t.owner.query("update visit set status = $2, starts_at = now() - make_interval(days => $3) where id = $1", [
      rows[0].id,
      status,
      days,
    ]);
  expect(await door()).toBeNull();
  await visit("confirmed", 0);
  expect(await door()).toBe("B-204");
  await visit("completed", 29);
  expect(await door()).toBe("B-204");
  await visit("completed", 31);
  expect(await door()).toBeNull();
  await visit("cancelled", 0);
  expect(await door()).toBeNull();
});

test("a chat closes 90 days after the last message of an ended offer, and can still be read", async () => {
  const other = await t.signIn("Ending seller");
  const made = await make.live(other);
  const buyer = await t.signIn("Late writer");
  const id = await start(buyer, "Hello", made.offerId);
  const quiet = (days: number) =>
    t.owner.query("update conversation set last_message_at = now() - make_interval(days => $2) where id = $1", [
      id,
      days,
    ]);
  const closedAt = async () => (await buyer.get(`/conversations/${id}`)).body.closedAt;
  const write = () => buyer.post(`/conversations/${id}/messages`, text("Still there?"));

  await quiet(91);
  expect(await closedAt()).toBeNull();
  await t.owner.query("update offer set status = 'closed' where id = $1", [made.offerId]);
  expect(await closedAt()).toBeTruthy();
  expect((await write()).body.code).toBe("WRONG_STEP");
  expect(await messagesOf(buyer, id)).toHaveLength(1);

  await quiet(89);
  expect(await closedAt()).toBeNull();
  expect((await write()).status).toBe(201);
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
  // The first enquiry also goes out by SMS.
  expect(rows.map((row) => row.channel)).toEqual(["browser", "site", "sms"]);
  expect(JSON.stringify(rows)).not.toContain("private question");
});

test("messages sent by the address of the offer count with the others", async () => {
  const buyer = await t.signIn("Writes too much");
  await start(buyer);
  const send = () => buyer.post(`/offers/${offerId}/conversations`, { message: text("Hello?") });
  const statuses = (await Promise.all(Array.from({ length: 31 }, send))).map((reply) => reply.status);
  expect(statuses.filter((status) => status === 429)).toHaveLength(2);
});
