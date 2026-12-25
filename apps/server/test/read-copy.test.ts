import { afterAll, beforeAll, expect, test } from "vitest";
import { asPerson, asRequest, asSystem, readFromCopy } from "../src/acting.ts";
import { connect, type Db, sql } from "../src/db.ts";
import { env } from "../src/env.ts";
import { FROM_COPY, OWN_CHANGE, openCopy } from "../src/read-copy.ts";
import { startTest, type Test } from "./help.ts";

let t: Test;
let db: Db;
let copy: ReturnType<typeof openCopy>;

/** The same database, but it refuses changes as a copy does, and says that it is one. */
const COPY_URL = `${env.DATABASE_URL}?options=-c%20default_transaction_read_only%3Don%20-c%20application_name%3Dcopy`;
const where = async () =>
  (await sql<{ name: string }>`select current_setting('application_name') as name`.execute(db)).rows[0]!.name;
const visit = <T>(work: () => Promise<T>) =>
  asRequest(() => {
    readFromCopy();
    return work();
  });

beforeAll(async () => {
  t = await startTest();
  copy = openCopy(COPY_URL, 4);
  await copy.look();
  db = connect(env.DATABASE_URL, 4, copy);
});
afterAll(async () => {
  await db.destroy();
  await copy.close();
  await t.stop();
});

test("only a request that asked for it reads from the copy", async () => {
  expect(await visit(where)).toBe("copy");
  expect(await asRequest(where)).not.toBe("copy");
  // Work for one person in a transaction may change things, so it stays with the main database.
  expect(await visit(() => asPerson(null, where))).not.toBe("copy");
});

test("a change goes to the main database, and the row rules hold on both", async () => {
  const person = await t.signIn("Copy reader");
  const other = await t.signIn("Somebody else");
  await t.owner.query(
    "insert into consent (account_id, purpose, notice_version, language, given) values ($1, 'marketing', '1', 'en', true)",
    [other.id],
  );
  const seen = await visit(
    async () => (await sql`select 1 from consent where account_id = ${other.id}`.execute(db)).rows,
  );
  expect(seen).toEqual([]);
  const add = sql<{ hits: number }>`insert into rate_limit (bucket, hits, resets_at)
    values ('copy', 1, now() + interval '1 minute') returning hits`;
  const { rows } = await visit(() => asSystem(() => add.execute(db)));
  expect(rows).toEqual([{ hits: 1 }]);
  expect(person.id).toBeTruthy();
});

test("a copy that is away or too far behind is not used", async () => {
  copy.failed();
  expect(copy.usable()).toBe(false);
  expect(await visit(where)).not.toBe("copy");
  await copy.look();
  expect(await visit(where)).toBe("copy");
  const gone = openCopy("postgres://nobody:x@127.0.0.1:9/none", 1);
  const lonely = connect(env.DATABASE_URL, 1, { ...gone, usable: () => true });
  const { rows } = await visit(() => sql<{ one: number }>`select 1 as one`.execute(lonely));
  expect(rows).toEqual([{ one: 1 }]);
  await lonely.destroy();
  await gone.close();
});

test("a query that the copy gives up in the middle is asked again", async () => {
  const { rows } = await visit(async () => {
    const running = sql<{ name: string }>`select current_setting('application_name') as name, pg_sleep(0.6)`.execute(
      db,
    );
    await new Promise((done) => setTimeout(done, 200));
    await t.owner.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'copy' and state = 'active'",
    );
    return running;
  });
  expect(rows[0]!.name).not.toBe("copy");
  await copy.look();
});

test("who changed something reads from the main database for a while", async () => {
  const before = env.READ_DATABASE_URL;
  Object.assign(env, { READ_DATABASE_URL: COPY_URL });
  try {
    const person = await t.signIn("Changes a name");
    const reply = await t.app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: { origin: env.SITE_URL, cookie: `session=${person.cookie}` },
      payload: { displayName: "New name" },
    });
    const cookies = [reply.headers["set-cookie"] ?? []].flat().join(";");
    if (reply.statusCode < 400) expect(cookies).toContain(OWN_CHANGE);
    else expect(cookies).not.toContain(OWN_CHANGE);
    const read = await t.app.inject({ method: "GET", url: "/v1/home" });
    expect([read.headers["set-cookie"] ?? []].flat().join(";")).not.toContain(OWN_CHANGE);
  } finally {
    Object.assign(env, { READ_DATABASE_URL: before });
  }
});

test("every address of the list is a route that reads", async () => {
  for (const url of FROM_COPY) expect([url, t.app.hasRoute({ method: "GET", url })]).toEqual([url, true]);
});
