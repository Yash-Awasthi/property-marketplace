import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { connect } from "../src/db.ts";
import { addDemo } from "../src/demo.ts";
import { addActivity } from "../src/demo-activity.ts";
import { env } from "../src/env.ts";
import { processDocument, processMedia } from "../src/processing.ts";
import { startTest, type Test } from "./help.ts";
import { DATABASE, PORT } from "./setup.ts";

const OWNER = `postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`;
let t: Test;
let api: string;
beforeAll(async () => {
  t = await startTest();
  await addDemo(OWNER, env.FILES_DIR);
  await t.app.listen({ port: 0, host: "127.0.0.1" });
  api = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
});
afterAll(() => t.stop());

/** Does what the worker does with new files, until it is told to stop. */
function work() {
  const worker = connect(env.WORKER_DATABASE_URL, 1);
  let going = true;
  const done = (async () => {
    while (going) {
      for (const [table, look] of [
        ["media", processMedia],
        ["document", processDocument],
      ] as const) {
        const { rows } = await t.owner.query(`select id from ${table} where state = 'checking'`);
        for (const { id } of rows) await look(worker, id);
      }
      await new Promise((next) => setTimeout(next, 50));
    }
    await worker.destroy();
  })();
  return () => {
    going = false;
    return done;
  };
}

const counts = async () => {
  const { rows } = await t.owner.query(`select (select count(*)::int from conversation) as chats,
    (select count(*)::int from visit where status = 'confirmed') as agreed,
    (select count(*)::int from visit where status = 'completed') as past,
    (select count(*)::int from review) as reviews, (select count(*)::int from complaint) as reports,
    (select count(*)::int from saved_property) as saved, (select count(*)::int from saved_search) as searches,
    (select count(*)::int from offer where status = 'checking') as waiting`);
  return rows[0];
};

test("a new copy shows chats, visits, a report and a listing to review, and gets them once", async () => {
  const stop = work();
  await addActivity(OWNER, api, env.SITE_URL);
  await stop();
  const once = { chats: 3, agreed: 1, past: 1, reviews: 1, reports: 1, saved: 3, searches: 1, waiting: 1 };
  expect(await counts()).toEqual(once);
  await addActivity(OWNER, api, env.SITE_URL);
  expect(await counts()).toEqual(once);
}, 60_000);
