import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { startTest, type Test } from "../help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("an unknown account and the own account cannot be blocked", async () => {
  const person = await t.signIn("Blocker");
  expect((await person.put(`/me/blocks/${randomUUID()}`)).status).toBe(404);
  expect((await person.put(`/me/blocks/${person.id}`)).status).toBe(400);
});

test("a new block is announced once to the server processes", async () => {
  const person = await t.signIn("First");
  const other = await t.signIn("Second");
  const listener = new pg.Client({ connectionString: env.DATABASE_URL });
  await listener.connect();
  const heard: unknown[] = [];
  listener.on("notification", ({ payload }) => heard.push(JSON.parse(payload!)));
  await listener.query("listen account_blocked");

  expect((await person.put(`/me/blocks/${other.id}`)).status).toBe(204);
  expect((await person.put(`/me/blocks/${other.id}`)).status).toBe(204);
  // Arrives behind any notice that was sent before it.
  await listener.query("select pg_notify('account_blocked', '\"end\"')");
  await expect.poll(() => heard).toContain("end");
  expect(heard).toEqual([{ blockerId: person.id, blockedId: other.id }, "end"]);
  await listener.end();
});
