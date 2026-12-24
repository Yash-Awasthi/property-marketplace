import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { env } from "../src/env.ts";
import { SESSION_COOKIE } from "../src/http.ts";
import { checkSessions } from "../src/live.ts";
import { type Client, startTest, type Test } from "./help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(async () => {
  await t.stop();
});

async function live(who: Client | null) {
  const socket: WebSocket = await t.app.injectWS("/v1/live", {
    headers: { origin: env.SITE_URL, ...(who && { cookie: `${SESSION_COOKIE}=${who.cookie}` }) },
  });
  // biome-ignore lint/suspicious/noExplicitAny: events are checked by the assertions
  const events: any[] = [];
  socket.on("message", (raw) => events.push(JSON.parse(raw.toString())));
  return { socket, events, send: (event: object) => socket.send(JSON.stringify(event)) };
}
const closed = (socket: WebSocket) => socket.readyState === socket.CLOSED;

test("one account holds ten connections and no more", async () => {
  const person = await t.signIn("Many tabs");
  const tabs: Awaited<ReturnType<typeof live>>[] = [];
  for (let i = 0; i < 10; i++) tabs.push(await live(person));
  const extra = await live(person);
  await expect.poll(() => closed(extra.socket)).toBe(true);
  expect(tabs.some((tab) => closed(tab.socket))).toBe(false);
  // A closed one makes room.
  tabs[0]!.socket.close();
  await expect.poll(() => closed(tabs[0]!.socket)).toBe(true);
  const next = await live(person);
  await expect.poll(() => next.events.some((event) => event.type === "ready")).toBe(true);
  for (const { socket } of [...tabs, next]) socket.terminate();
});

test("a visitor who watches nothing is let go after five seconds", async () => {
  const idle = await live(null);
  const watching = await live(null);
  watching.send({ type: "property.watch", propertyId: crypto.randomUUID() });
  const signedIn = await live(await t.signIn("Stays"));
  await expect.poll(() => closed(idle.socket), { timeout: 8000 }).toBe(true);
  expect(closed(watching.socket)).toBe(false);
  expect(closed(signedIn.socket)).toBe(false);
  watching.socket.terminate();
  signedIn.socket.terminate();
}, 15_000);

test("an account that is leaving cannot write over the socket", async () => {
  const person = await t.signIn("Leaver");
  await t.owner.query("update account set delete_after = now() + interval '7 days' where id = $1", [person.id]);
  const tab = await live(person);
  tab.send({ type: "conversation.read", conversationId: crypto.randomUUID(), sequence: 0 });
  await expect.poll(() => tab.events.find((event) => event.type === "error")?.data.code).toBe("RESTRICTED");
  tab.socket.terminate();
});

test("70,000 sessions are checked in groups", async () => {
  const person = await t.signIn("One of many");
  const { rows } = await t.owner.query("select id from session where account_id = $1", [person.id]);
  const sessions = [...Array.from({ length: 70_000 }, () => crypto.randomUUID()), rows[0].id as string];
  const { valid, failed } = await checkSessions(t.db, sessions);
  expect([...valid]).toEqual([[rows[0].id, "active"]]);
  expect(failed.size).toBe(0);
}, 60_000);
