import { readdir, readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../../src/clock.ts";
import type * as senders from "../../src/senders.ts";
import { lastText } from "../../src/sms.ts";
import { noticeText, TEMPLATES } from "../../src/templates.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

const failing = vi.hoisted(() => new Set<string>());
vi.mock("../../src/senders.ts", async (original) => {
  const real = await original<typeof senders>();
  return {
    sendOutside: async (...args: Parameters<typeof real.sendOutside>) => {
      if (failing.has(args[1].accountId)) throw new Error("provider is away");
      return real.sendOutside(...args);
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

test("two workers send each notice once, and it holds no private text", async () => {
  const person = await t.signIn("Texted");
  await t.signIn("Texted", person.phone);
  await Promise.all([clock.sendNotices(make.worker), clock.sendNotices(make.worker)]);
  expect(lastText(person.phone)).toBe(noticeText("new_sign_in", "en"));
  const { rows } = await t.owner.query("select sent_at from notification where account_id = $1 and channel = 'sms'", [
    person.id,
  ]);
  expect(rows).toHaveLength(1);
  expect(rows[0].sent_at).toBeTruthy();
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
  const { rows } = await t.owner.query(
    "insert into notification (account_id, dedupe_key, channel, template) values ($1, 'retry', 'sms', 'new_message') returning id",
    [person.id],
  );
  const state = async () =>
    (
      await t.owner.query(
        "select attempts, sent_at is not null as sent, next_try_at > now() as later from notification where id = $1",
        [rows[0].id],
      )
    ).rows[0];
  failing.add(person.id);
  await clock.sendNotices(make.worker);
  await clock.sendNotices(make.worker);
  expect(await state()).toEqual({ attempts: 1, sent: false, later: true });
  await t.owner.query("update notification set next_try_at = now() - interval '1 minute' where id = $1", [rows[0].id]);
  failing.delete(person.id);
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 1, sent: true });
  await t.owner.query("update notification set sent_at = null, attempts = 5, next_try_at = null where id = $1", [
    rows[0].id,
  ]);
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 5, sent: false });
});
