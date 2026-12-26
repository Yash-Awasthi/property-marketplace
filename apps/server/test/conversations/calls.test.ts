import { createHmac } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { asAccount } from "../../src/db.ts";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { endSilentCalls, startCheckCall } from "../../src/modules/calls.ts";
import { type Client, socketFrom, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Chat Seller");
  ({ offerId } = await make.live(seller));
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
      onInit: (made: WebSocket) => made.on("message", (raw) => events.push(JSON.parse(raw.toString()))),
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

/** A chat where both allowed calls, so quiet hours never stand in the way. */
async function pair(name: string) {
  const buyer = await t.signIn(name);
  const id = await start(buyer);
  await seller.put(`/conversations/${id}/call-permission`, { allow: true });
  await buyer.put(`/conversations/${id}/call-permission`, { allow: true });
  const call = () => buyer.post(`/conversations/${id}/calls`, { medium: "browser_voice" });
  return { buyer, id, call };
}
const ringing = async (call: () => ReturnType<Client["post"]>) => {
  const reply = await call();
  expect(reply.status).toBe(201);
  return reply.body.id as string;
};
const outcomeOf = async (callId: string) =>
  (await t.owner.query("select outcome, ended_at from call_record where id = $1", [callId])).rows[0];
const ends = (callId: string, outcome: string) =>
  expect.poll(async () => (await outcomeOf(callId)).outcome, { timeout: 5000 }).toBe(outcome);
const block = (blocker: Client, blocked: Client) =>
  t.owner.query("insert into account_block (blocker_id, blocked_id) values ($1, $2)", [blocker.id, blocked.id]);
const unblock = () => t.owner.query("delete from account_block where blocker_id = $1", [seller.id]);

test("calls need permission, proof of who calls and a waking hour", async () => {
  const buyer = await t.signIn("Caller");
  const id = await start(buyer);
  const call = () => buyer.post(`/conversations/${id}/calls`, { medium: "browser_voice" });
  expect((await call()).body.code).toBe("CALLS_OFF");
  await seller.put(`/conversations/${id}/call-permission`, { allow: true });

  const hour =
    Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;
  await seller.patch("/me", { quietFrom: hour, quietTo: (hour + 1) % 24 });
  expect((await call()).body.code).toBe("QUIET_HOURS");
  await buyer.put(`/conversations/${id}/call-permission`, { allow: true });

  const [a, b] = await Promise.all([live(buyer), live(seller)]);
  const made = await call();
  expect(made.status).toBe(201);
  await b.wait("call.changed");
  // A browser that connects while it rings hears about it too, but the caller does not.
  const [late, again] = await Promise.all([live(seller), live(buyer)]);
  await late.wait("call.changed");
  expect(late.first("call.changed")).toMatchObject({ callId: made.body.id, outcome: "ringing", name: "Caller" });
  expect(again.first("call.changed")).toBeUndefined();
  for (const { socket } of [late, again]) socket.terminate();
  expect((await buyer.post(`/calls/${made.body.id}/answer`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/calls/${made.body.id}/answer`)).body.outcome).toBe("answered");

  a.send({ type: "call.signal", callId: made.body.id, signal: { sdp: '"'.repeat(9000) } });
  await expect.poll(() => b.events.filter((event) => event.type === "call.signal").length).toBeGreaterThan(1);
  const parts = b.events.filter((event) => event.type === "call.signal").map((event) => event.data);
  const joined = parts
    .sort((x, y) => x.part - y.part)
    .map((part) => part.text)
    .join("");
  expect(JSON.parse(joined).sdp).toHaveLength(9000);

  const consent = (who: Client, agree: boolean) => who.put(`/calls/${made.body.id}/recording-consent`, { agree });
  expect((await consent(buyer, true)).body.recording).toBe(false);
  expect((await consent(seller, true)).body.recording).toBe(true);
  // Whoever has used up their messages can still take the yes back.
  await t.owner.query(
    `insert into rate_limit (bucket, hits, resets_at) values ($1, 100000, now() + interval '1 minute')
     on conflict (bucket) do update set hits = 100000`,
    [`message:${buyer.id}`],
  );
  expect((await consent(buyer, true)).status).toBe(429);
  expect((await consent(buyer, false)).body.recording).toBe(false);
  await t.owner.query("delete from rate_limit where bucket = $1", [`message:${buyer.id}`]);
  const { rows } = await t.owner.query("select stopped_at from recording where call_id = $1", [made.body.id]);
  expect(rows[0].stopped_at).toBeTruthy();

  expect((await buyer.post(`/calls/${made.body.id}/end`)).body.outcome).toBe("ended");
  await seller.put(`/conversations/${id}/call-permission`, { allow: false });
  expect((await call()).body.code).toBe("CALLS_OFF");
  await seller.patch("/me", { quietFrom: 21, quietTo: 8 });
  a.socket.terminate();
  b.socket.terminate();
});

test("the seller needs an identity check, the buyer a phone, and more only when the seller asks", async () => {
  const { buyer, id, call } = await pair("Proof buyer");
  const identity = (interval: string) =>
    t.owner.query(
      "update verification set expires_at = now() + $2::interval where account_id = $1 and kind = 'identity'",
      [seller.id, interval],
    );
  await identity("-1 day");
  expect((await call()).body.code).toBe("IDENTITY_NEEDED");
  await identity("1 year");
  expect((await buyer.post(`/calls/${await ringing(call)}/end`)).body.outcome).toBe("cancelled");

  const ask = (who: Client, identityNeeded: boolean) =>
    who.put(`/conversations/${id}/call-permission`, { allow: true, identityNeeded });
  expect((await ask(buyer, true)).status).toBe(403);
  expect((await ask(seller, true)).status).toBe(204);
  expect((await call()).body.code).toBe("IDENTITY_NEEDED");
  expect((await ask(seller, false)).status).toBe(204);
  await buyer.post(`/calls/${await ringing(call)}/end`);
  await ask(seller, true);
  await make.verify(buyer);
  await buyer.post(`/calls/${await ringing(call)}/end`);

  await t.owner.query(
    "update account set phone_hash = null, email_hash = sha256(convert_to(id::text, 'UTF8')) where id = $1",
    [buyer.id],
  );
  expect((await call()).body).toMatchObject({ code: "PHONE_NEEDED" });
});

test("a call the caller stops is cancelled, not missed", async () => {
  const { buyer, call } = await pair("Hasty");
  const callId = await ringing(call);
  expect((await buyer.post(`/calls/${callId}/end`)).body.outcome).toBe("cancelled");
  const { rows } = await t.owner.query("select 1 from notification where account_id = $1 and template = $2", [
    seller.id,
    "missed_call",
  ]);
  expect(rows).toHaveLength(0);
});

test("a block ends a ringing call and a running call, and says nothing about why", async () => {
  const { buyer, call } = await pair("Blocked caller");
  const a = await live(buyer);
  const first = await ringing(call);
  expect((await seller.put(`/me/blocks/${buyer.id}`)).status).toBe(204);
  await ends(first, "declined");
  await expect.poll(() => a.events.some((event) => event.data?.ended)).toBe(true);
  expect(JSON.stringify(a.events)).not.toMatch(/block/i);
  await seller.delete(`/me/blocks/${buyer.id}`);

  const second = await ringing(call);
  await seller.post(`/calls/${second}/answer`);
  await seller.put(`/me/blocks/${buyer.id}`);
  await ends(second, "ended");
  await unblock();
  a.socket.terminate();
});

test("the answer and each signal look at the rules again", async () => {
  const { buyer, id, call } = await pair("Checked");
  const a = await live(buyer);

  const first = await ringing(call);
  // Written past the server, so only the check of the step can find it.
  await block(seller, buyer);
  expect((await seller.post(`/calls/${first}/answer`)).body.code).toBe("WRONG_STEP");
  expect((await outcomeOf(first)).outcome).toBe("cancelled");
  await unblock();

  const second = await ringing(call);
  await seller.post(`/calls/${second}/answer`);
  const b = await live(seller);
  a.send({ type: "call.signal", callId: second, signal: { candidate: 1 } });
  await b.wait("call.signal");
  b.socket.terminate();
  await block(seller, buyer);
  a.send({ type: "call.signal", callId: second, signal: { candidate: 2 } });
  await a.wait("error");
  expect(a.first("error").code).toBe("WRONG_STEP");
  await ends(second, "ended");
  await unblock();

  const third = await ringing(call);
  await seller.post(`/calls/${third}/answer`);
  await seller.put(`/conversations/${id}/call-permission`, { allow: false });
  expect((await outcomeOf(third)).outcome).toBe("ended");
  a.socket.terminate();
});

test("signals wait until the other page is ready", async () => {
  const { buyer, call } = await pair("Early");
  const a = await live(buyer);
  const callId = await ringing(call);
  await seller.post(`/calls/${callId}/answer`);
  a.send({ type: "call.signal", callId, signal: { candidate: "early" } });
  await new Promise((done) => setTimeout(done, 500));
  const b = await live(seller);
  await b.wait("ready");
  expect(b.first("call.signal")).toBeUndefined();
  b.send({ type: "call.ready", callId });
  await b.wait("call.signal");
  expect(JSON.parse(b.first("call.signal").text)).toEqual({ candidate: "early" });
  await buyer.post(`/calls/${callId}/end`);
  a.socket.terminate();
  b.socket.terminate();
});

test("a call without a sign of life ends by itself", async () => {
  const { buyer, call } = await pair("Gone");
  const age = (callId: string) =>
    t.owner.query(
      "update call_record set started_at = now() - interval '50 seconds', last_sign_at = now() - interval '50 seconds' where id = $1",
      [callId],
    );
  const unanswered = await ringing(call);
  await age(unanswered);
  await endSilentCalls(t.db);
  expect((await outcomeOf(unanswered)).outcome).toBe("missed");

  const talking = await ringing(call);
  await seller.post(`/calls/${talking}/answer`);
  await age(talking);
  const a = await live(buyer);
  a.send({ type: "call.alive", callId: talking });
  await expect
    .poll(async () => {
      const { rows } = await t.owner.query(
        "select last_sign_at > now() - interval '10 seconds' as fresh from call_record where id = $1",
        [talking],
      );
      return rows[0].fresh;
    })
    .toBe(true);
  await endSilentCalls(t.db);
  expect((await outcomeOf(talking)).ended_at).toBeNull();

  // The page closes.
  a.socket.terminate();
  await age(talking);
  await endSilentCalls(t.db);
  expect((await outcomeOf(talking)).outcome).toBe("failed");
});

test("a restricted person finishes a running call and starts none", async () => {
  const { buyer, call } = await pair("Restricted caller");
  const callId = await ringing(call);
  await seller.post(`/calls/${callId}/answer`);
  await t.owner.query("update account set status = 'restricted' where id = $1", [buyer.id]);
  const [a, b] = await Promise.all([live(buyer), live(seller)]);
  a.send({ type: "call.signal", callId, signal: { candidate: 1 } });
  await b.wait("call.signal");
  b.socket.terminate();
  expect((await buyer.get("/me/relay")).status).toBe(200);
  expect((await buyer.post(`/calls/${callId}/end`)).body.outcome).toBe("ended");
  expect(a.first("error")).toBeUndefined();
  expect((await call()).body.code).toBe("RESTRICTED");
  a.socket.terminate();
});

test("a video check of land can carry a call between the seller and the reviewer", async () => {
  const reviewer = await make.staffMember("reviewer", "Video reviewer");
  const { rows } = await t.owner.query(
    "insert into live_video_check (offer_id, reviewer_id) values ($1, $2) returning id",
    [offerId, reviewer.id],
  );
  const person = { id: reviewer.id, name: "Video reviewer" } as Parameters<typeof startCheckCall>[1];
  const made = await asAccount(t.db, reviewer.id, (trx) => startCheckCall(trx, person, rows[0].id));
  const stranger = await t.signIn("Stranger");
  expect((await stranger.post(`/calls/${made.id}/answer`)).body.code).toBe("NOT_FOUND");
  expect((await seller.post(`/calls/${made.id}/answer`)).body.outcome).toBe("answered");
  expect((await seller.put(`/calls/${made.id}/recording-consent`, { agree: true })).status).toBe(404);
  expect((await seller.post(`/calls/${made.id}/end`)).body.outcome).toBe("ended");
});

test("relay passwords are only for a running call and end in ten minutes", async () => {
  expect((await t.client().get("/me/relay")).status).toBe(401);
  const { buyer, call } = await pair("Relayed");
  expect((await buyer.get("/me/relay")).body.code).toBe("WRONG_STEP");
  const callId = await ringing(call);
  expect((await buyer.get("/me/relay")).body).toEqual({ iceServers: [], relayOnly: false });
  const stranger = await t.signIn("Stranger");
  expect((await stranger.get(`/me/relay?callId=${callId}`)).body.code).toBe("WRONG_STEP");

  Object.assign(env, { TURN_URLS: ["turn:relay.example.test:3478"], TURN_SECRET: "shared-with-the-relay" });
  const { body } = await seller.get(`/me/relay?callId=${callId}`);
  Object.assign(env, { TURN_URLS: [], TURN_SECRET: undefined });
  const [server] = body.iceServers;
  expect(body.relayOnly).toBe(true);
  const left = Number(server.username.split(":")[0]) - Date.now() / 1000;
  expect(left).toBeGreaterThan(9 * 60);
  expect(left).toBeLessThanOrEqual(10 * 60);
  expect(server.credential).toBe(createHmac("sha1", "shared-with-the-relay").update(server.username).digest("base64"));
  expect(server.username).not.toContain(seller.id);

  await buyer.post(`/calls/${callId}/end`);
  expect((await buyer.get("/me/relay")).body.code).toBe("WRONG_STEP");
  for (let i = 0; i < 20; i++) await buyer.get("/me/relay");
  expect((await buyer.get("/me/relay")).status).toBe(429);
});

test("a second call in a chat with an open call is refused", async () => {
  const { buyer, call } = await pair("Twice");
  const callId = await ringing(call);
  expect((await call()).body.code).toBe("WRONG_STEP");
  await buyer.post(`/calls/${callId}/end`);
  await buyer.post(`/calls/${await ringing(call)}/end`);
});

test("words about calls and recording count as messages", async () => {
  const { buyer, id, call } = await pair("Switches on and off");
  const callId = await ringing(call);
  await seller.post(`/calls/${callId}/answer`);
  await t.owner.query("delete from rate_limit where bucket like 'message:%'");
  for (let i = 0; i < 30; i++) await seller.post(`/conversations/${id}/messages`, text(`m${i}`));
  const asked = await seller.put(`/conversations/${id}/call-permission`, { allow: true, identityNeeded: true });
  const agreed = await seller.put(`/calls/${callId}/recording-consent`, { agree: true });
  expect([asked.status, agreed.status]).toEqual([429, 429]);
  // The permission alone writes nothing, so it can always be taken back.
  expect((await seller.put(`/conversations/${id}/call-permission`, { allow: false })).status).toBe(204);
  await buyer.post(`/calls/${callId}/end`);
});
