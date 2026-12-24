import { createHmac } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { type Client, startTest, type Test } from "../help.ts";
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

test("calls need permission, identity checks and a waking hour", async () => {
  const buyer = await t.signIn("Caller");
  const id = await start(buyer);
  const call = () => buyer.post(`/conversations/${id}/calls`, { medium: "browser_voice" });
  expect((await call()).body.code).toBe("CALLS_OFF");
  await seller.put(`/conversations/${id}/call-permission`, { allow: true });
  expect((await call()).body.code).toBe("IDENTITY_NEEDED");
  await make.verify(buyer);

  const hour =
    Number(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;
  await seller.patch("/me", { quietFrom: hour, quietTo: (hour + 1) % 24 });
  expect((await call()).body.code).toBe("QUIET_HOURS");
  await buyer.put(`/conversations/${id}/call-permission`, { allow: true });

  const [a, b] = await Promise.all([live(buyer), live(seller)]);
  const ringing = await call();
  expect(ringing.status).toBe(201);
  await b.wait("call.changed");
  // A browser that connects while it rings hears about it too, but the caller does not.
  const [late, again] = await Promise.all([live(seller), live(buyer)]);
  await late.wait("call.changed");
  expect(late.first("call.changed")).toMatchObject({ callId: ringing.body.id, outcome: "ringing", name: "Caller" });
  expect(again.first("call.changed")).toBeUndefined();
  for (const { socket } of [late, again]) socket.terminate();
  expect((await buyer.post(`/calls/${ringing.body.id}/answer`)).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/calls/${ringing.body.id}/answer`)).body.outcome).toBe("answered");

  a.send({ type: "call.signal", callId: ringing.body.id, signal: { sdp: '"'.repeat(9000) } });
  await expect.poll(() => b.events.filter((event) => event.type === "call.signal").length).toBeGreaterThan(1);
  const parts = b.events.filter((event) => event.type === "call.signal").map((event) => event.data);
  const joined = parts
    .sort((x, y) => x.part - y.part)
    .map((part) => part.text)
    .join("");
  expect(JSON.parse(joined).sdp).toHaveLength(9000);

  const consent = (who: Client, agree: boolean) => who.put(`/calls/${ringing.body.id}/recording-consent`, { agree });
  expect((await consent(buyer, true)).body.recording).toBe(false);
  expect((await consent(seller, true)).body.recording).toBe(true);
  expect((await consent(buyer, false)).body.recording).toBe(false);
  const { rows } = await t.owner.query("select stopped_at from recording where call_id = $1", [ringing.body.id]);
  expect(rows[0].stopped_at).toBeTruthy();

  expect((await buyer.post(`/calls/${ringing.body.id}/end`)).body.outcome).toBe("answered");
  await seller.put(`/conversations/${id}/call-permission`, { allow: false });
  expect((await call()).body.code).toBe("CALLS_OFF");
  await seller.patch("/me", { quietFrom: 21, quietTo: 8 });
  a.socket.terminate();
  b.socket.terminate();
});

test("relay passwords end by themselves and need an account", async () => {
  expect((await t.client().get("/me/relay")).status).toBe(401);
  const person = await t.signIn("Caller");
  expect((await person.get("/me/relay")).body).toEqual({ iceServers: [], relayOnly: false });
  Object.assign(env, { TURN_URLS: ["turn:relay.example.test:3478"], TURN_SECRET: "shared-with-the-relay" });
  const { body } = await person.get("/me/relay");
  Object.assign(env, { TURN_URLS: [], TURN_SECRET: undefined });
  const [server] = body.iceServers;
  expect(body.relayOnly).toBe(true);
  const left = Number(server.username.split(":")[0]) - Date.now() / 1000;
  expect(left).toBeGreaterThan(3 * 3600);
  expect(left).toBeLessThan(5 * 3600);
  expect(server.credential).toBe(createHmac("sha1", "shared-with-the-relay").update(server.username).digest("base64"));
  expect(server.username).not.toContain(person.id);
});
