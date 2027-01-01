import { afterAll, beforeAll, expect, test } from "vitest";
import type { WebSocket } from "ws";
import { buildApp } from "../src/app.ts";
import { env } from "../src/env.ts";
import { SESSION_COOKIE } from "../src/http.ts";
import { announce, checkSessions } from "../src/live.ts";
import { type Client, socketFrom, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(async () => {
  await t.stop();
});

async function live(who: Client | null, app = t.app, address?: string) {
  // biome-ignore lint/suspicious/noExplicitAny: events are checked by the assertions
  const events: any[] = [];
  let code: number | undefined;
  const socket: WebSocket = await app.injectWS(
    "/v1/live",
    {
      headers: { origin: env.SITE_URL, ...(who && { cookie: `${SESSION_COOKIE}=${who.cookie}` }) },
      socket: socketFrom(address),
    },
    // Listening from the start, so the first event is not missed.
    {
      onInit: (made: WebSocket) => {
        made.on("message", (raw) => events.push(JSON.parse((raw as Buffer).toString())));
        made.on("close", (reason) => {
          code = reason;
        });
      },
    },
  );
  return { socket, events, code: () => code, send: (event: object) => socket.send(JSON.stringify(event)) };
}
type Tab = Awaited<ReturnType<typeof live>>;
const closed = (socket: WebSocket) => socket.readyState === socket.CLOSED;
const of = (tab: Tab, type: string) => tab.events.filter((event) => event.type === type);
const allReady = (tabs: Tab[]) =>
  expect.poll(() => tabs.every((tab) => of(tab, "ready").length), { timeout: 10_000 }).toBe(true);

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

test("among hundreds of connections an event reaches only those it is for", async () => {
  const people: Client[] = [];
  for (let i = 0; i < 30; i++) people.push(await t.signIn(`Crowd ${i}`));
  const tabs = await Promise.all(
    Array.from({ length: 300 }, (_, i) => live(people[i % 30]!, t.app, `10.9.${i % 3}.1`)),
  );
  await allReady(tabs);

  for (const [i, person] of people.entries()) {
    await announce(t.db, { type: "visit.changed", to: [person.id], data: { n: i } });
  }
  const property = crypto.randomUUID();
  const watchers = tabs.slice(0, 5);
  for (const tab of watchers) tab.send({ type: "property.watch", propertyId: property });
  // The watching is known once a later message on the same connection has been answered.
  for (const tab of watchers) tab.send({ type: "nothing" });
  await expect.poll(() => watchers.every((tab) => of(tab, "error").length)).toBe(true);
  await announce(t.db, { type: "offer.changed", property, data: {} });
  // Sent last, so whatever came before it has arrived too.
  await announce(t.db, { type: "visit.changed", to: people.map((person) => person.id), data: { n: "end" } });
  await expect.poll(() => tabs.every((tab) => of(tab, "visit.changed").length === 2), { timeout: 10_000 }).toBe(true);
  for (const [i, tab] of tabs.entries()) {
    expect(of(tab, "visit.changed").map((event) => event.data.n)).toEqual([i % 30, "end"]);
    expect(of(tab, "offer.changed")).toHaveLength(i < 5 ? 1 : 0);
  }

  const { rows } = await t.owner.query("select id from session where account_id = $1", [people[0]!.id]);
  await announce(t.db, { type: "session.ended", session: rows[0].id });
  await expect.poll(() => tabs.filter((tab) => closed(tab.socket)).length).toBe(10);
  expect(tabs.every((tab, i) => closed(tab.socket) === (i % 30 === 0))).toBe(true);
  expect(tabs[0]!.code()).toBe(4401);
  for (const { socket } of tabs) socket.terminate();
}, 60_000);

test("a server that stops tells its pages to come back later", async () => {
  const app = await buildApp(t.db);
  await app.ready();
  const tab = await live(await t.signIn("Restarted"), app);
  await allReady([tab]);
  await app.close();
  await expect.poll(tab.code, { timeout: 8000 }).toBe(1012);
});

test("after the listening connection is lost, pages come back and events arrive again", async () => {
  const person = await t.signIn("Missed");
  const tab = await live(person);
  await allReady([tab]);
  const listening = "from pg_stat_activity where datname = current_database() and application_name = $1";
  const name = `live ${process.pid}`;
  const { rows: before } = await t.owner.query(`select pid ${listening}`, [name]);
  await t.owner.query(`select pg_terminate_backend(pid) ${listening}`, [name]);
  await expect.poll(tab.code).toBe(1012);
  // Listening again, on a new connection.
  await expect
    .poll(
      async () => {
        const { rows } = await t.owner.query(`select pid ${listening} and query = 'listen account_blocked'`, [name]);
        return rows.some((row) => !before.some((old) => old.pid === row.pid));
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  let back = await live(person);
  await expect
    .poll(async () => {
      if (closed(back.socket)) back = await live(person);
      return of(back, "ready").length;
    })
    .toBe(1);
  await announce(t.db, { type: "visit.changed", to: [person.id], data: {} });
  await expect.poll(() => of(back, "visit.changed").length).toBe(1);
  back.socket.terminate();
}, 30_000);

test("two quick messages keep their order", async () => {
  const seller = await t.signIn("Order seller");
  const buyer = await t.signIn("Order buyer");
  const make = maker(t);
  const { offerId } = await make.live(seller);
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Hello" },
  });
  const tab = await live(buyer);
  await allReady([tab]);
  const bodies = ["One", "Two", "Three", "Four"];
  for (const body of bodies) {
    const message = { id: crypto.randomUUID(), body };
    tab.send({ type: "message.send", conversationId: chat.body.id, message });
  }
  await expect.poll(() => of(tab, "message.saved").length, { timeout: 10_000 }).toBe(bodies.length);
  const { rows } = await t.owner.query("select body from message where conversation_id = $1 order by sequence", [
    chat.body.id,
  ]);
  expect(rows.map((row) => row.body)).toEqual(["Hello", ...bodies]);
  tab.socket.terminate();
  await make.stop();
});

test("a reading mark that is refused is not kept", async () => {
  const visitor = await live(null);
  const conversationId = crypto.randomUUID();
  const mark = (sequence: number) => visitor.send({ type: "conversation.read", conversationId, sequence });
  mark(1);
  await expect.poll(() => of(visitor, "error").length).toBe(1);
  // The first of these two gives way to the second, as for a person who is signed in.
  mark(2);
  mark(3);
  visitor.send({ type: "nothing" });
  await expect.poll(() => of(visitor, "error").map((event) => event.data.code)).toContain("BAD_REQUEST");
  expect(of(visitor, "error").map((event) => event.data.code)).toEqual(["SIGN_IN", "SIGN_IN", "BAD_REQUEST"]);
  visitor.socket.terminate();
});
