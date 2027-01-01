import { readdir, readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../../src/clock.ts";
import type * as senders from "../../src/senders.ts";
import { lastText } from "../../src/sms.ts";
import { noticeText, TEMPLATES } from "../../src/templates.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

const { failing, slow } = vi.hoisted(() => ({ failing: new Set<string>(), slow: new Map<string, Promise<void>>() }));
vi.mock("../../src/senders.ts", async (original) => {
  const real = await original<typeof senders>();
  return {
    ...real,
    deliver: async (...args: Parameters<typeof real.deliver>) => {
      if (failing.has(args[1].accountId)) throw new Error("provider is away");
      await slow.get(args[1].accountId);
      return real.deliver(...args);
    },
  };
});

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

/** One waiting notice, as notify() saves it. */
async function put(
  accountId: string,
  { template = "new_message", topic = "messages", channel = "sms", age = "0 minutes", data = {} } = {},
) {
  // Nobody is asleep in these tests unless one says so.
  await t.owner.query("update account set quiet_from = 0, quiet_to = 0 where id = $1 and quiet_from <> 1", [accountId]);
  const { rows } = await t.owner.query(
    `insert into notification (account_id, dedupe_key, channel, template, topic, data, created_at)
     values ($1, gen_random_uuid()::text, $2, $3, $4, $5, now() - $6::interval) returning id`,
    [accountId, channel, template, topic, data, age],
  );
  return rows[0].id as string;
}
const resultsOf = async (accountId: string): Promise<string[]> =>
  (
    await t.owner.query(
      "select result from notification where account_id = $1 and channel <> 'site' order by created_at, id",
      [accountId],
    )
  ).rows.map((row) => row.result);

test("two workers send each notice once, and it holds no private text", async () => {
  const person = await t.signIn("Texted");
  await put(person.id, { template: "new_sign_in", topic: "security" });
  await Promise.all([clock.sendNotices(make.worker), clock.sendNotices(make.worker)]);
  expect(lastText(person.phone)).toBe(noticeText("new_sign_in", "en"));
  expect(await resultsOf(person.id)).toEqual(["sent"]);
});

test("every notice the program sends has text in both languages", async () => {
  const folder = new URL("../../src/", import.meta.url);
  const used = new Set<string>();
  for (const name of await readdir(folder, { recursive: true })) {
    if (!name.endsWith(".ts")) continue;
    const code = await readFile(new URL(name.replaceAll("\\", "/"), folder), "utf8");
    for (const [, template] of code.matchAll(/notify\(\s*[\w.]+,\s*[^,]+,\s*"\w+",\s*"(\w+)"/g)) used.add(template!);
  }
  expect(used.size).toBeGreaterThan(15);
  for (const template of used) expect(TEMPLATES).toContain(template);
  for (const template of TEMPLATES) {
    expect(noticeText(template, "hi")).toMatch(/[\u0900-\u097f]/);
    expect(noticeText(template, "en")).toMatch(/^[\x20-\x7e’]+$/);
  }
});

test("a failed notice is tried again later, five times at most", async () => {
  const person = await t.signIn("Hard to reach");
  const id = await put(person.id);
  const state = async () =>
    (
      await t.owner.query(
        "select attempts, sent_at is not null as sent, next_try_at > now() as later from notification where id = $1",
        [id],
      )
    ).rows[0];
  failing.add(person.id);
  await clock.sendNotices(make.worker);
  await clock.sendNotices(make.worker);
  expect(await state()).toEqual({ attempts: 1, sent: false, later: true });
  await t.owner.query("update notification set next_try_at = now() - interval '1 minute' where id = $1", [id]);
  failing.delete(person.id);
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 1, sent: true });
  await t.owner.query(
    "update notification set sent_at = null, result = null, handed_over_at = null, attempts = 5, next_try_at = null where id = $1",
    [id],
  );
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 5, sent: false });
  expect(await resultsOf(person.id)).toEqual(["given_up"]);
});

test("a slow supplier holds up its own channel only", async () => {
  const [waits, goes] = [await t.signIn("Slow"), await t.signIn("Fast")];
  let release = () => {};
  slow.set(waits.id, new Promise((done) => (release = done)));
  await put(waits.id, { channel: "sms" });
  await put(goes.id, { channel: "browser" });
  const run = clock.sendNotices(make.worker);
  await expect.poll(() => resultsOf(goes.id)).toEqual(["not_set_up"]);
  expect(await resultsOf(waits.id)).toEqual([null]);
  release();
  await run;
  expect(await resultsOf(waits.id)).toEqual(["sent"]);
});

test("a message that was being sent when the worker died is named and not sent again", async () => {
  const person = await t.signIn("Cut off");
  const id = await put(person.id);
  const claimed = await put(person.id);
  await t.owner.query(
    "update notification set claimed_until = now() - interval '1 minute', handed_over_at = now() - interval '6 minutes' where id = $1",
    [id],
  );
  // This one was only taken, so it is safe to send.
  await t.owner.query("update notification set claimed_until = now() - interval '1 minute' where id = $1", [claimed]);
  await clock.sendNotices(make.worker);
  expect((await resultsOf(person.id)).sort()).toEqual(["sent", "uncertain"]);
});

test("after three days off, old news is given up and what matters still goes out", async () => {
  const person = await t.signIn("Three days");
  await put(person.id, { age: "3 days" });
  await put(person.id, { age: "3 days", template: "legal_order", topic: "security" });
  await clock.sendNotices(make.worker);
  expect((await resultsOf(person.id)).sort()).toEqual(["given_up", "sent"]);
});

test("in quiet hours only what cannot wait goes out", async () => {
  const person = await t.signIn("Asleep");
  await t.owner.query(
    `update account set quiet_from = extract(hour from now() at time zone 'Asia/Kolkata'),
       quiet_to = (extract(hour from now() at time zone 'Asia/Kolkata')::int + 2) % 24 where id = $1`,
    [person.id],
  );
  const { rows } = await t.owner.query(
    `insert into notification (account_id, dedupe_key, channel, template, topic)
     select $1, 'quiet:' || topic, 'sms', 'new_message', topic from unnest(array['messages', 'security', 'visits']) as topic
     returning id`,
    [person.id],
  );
  expect(rows).toHaveLength(3);
  await clock.sendNotices(make.worker);
  const { rows: found } = await t.owner.query(
    "select topic, result from notification where account_id = $1 and dedupe_key like 'quiet:%' order by topic",
    [person.id],
  );
  expect(found).toEqual([
    { topic: "messages", result: null },
    { topic: "security", result: "sent" },
    { topic: "visits", result: null },
  ]);
});
