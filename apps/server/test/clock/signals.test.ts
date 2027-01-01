import { afterAll, beforeAll, expect, test } from "vitest";
import { findLinkedAccounts, findSignals } from "../../src/clock/signals.ts";
import { settings } from "../../src/settings.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
type Person = Awaited<ReturnType<Test["signIn"]>>;

const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const cases = (...people: Person[]) =>
  rows(
    "select id, account_id, score, details, decided_at from fraud_signal where kind = 'linked_accounts' and account_id = any($1) order by created_at",
    [people.map((person) => person.id)],
  );
const signedInFrom = (person: Person, address: string) =>
  t.owner.query(
    "insert into security_event (kind, account_id, address, device) values ('sign_in', $1, $2, 'Phone of the family')",
    [person.id, address],
  );
const PAPER = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer<<>>\n%%EOF");
const paper = () => Buffer.concat([PAPER, Buffer.from(`\n%${crypto.randomUUID()}`)]);
const TEXT = "A quiet flat on the second floor with morning light, a lift, covered parking and a park across the road.";

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

test("a family with one phone is no case", async () => {
  const [mother, son] = [await t.signIn("Mother"), await t.signIn("Son")];
  await signedInFrom(mother, "198.51.100.1");
  await signedInFrom(son, "198.51.100.1");
  await findLinkedAccounts(make.worker);
  expect(await cases(mother, son)).toEqual([]);
});

test("colleagues of one office are no case, whatever they share", async () => {
  const [boss, clerk] = [await t.signIn("Boss"), await t.signIn("Clerk")];
  const { rows: made } = await t.owner.query(
    "insert into organisation (name, kind, created_by) values ('Shree Homes', 'builder', $1) returning id",
    [boss.id],
  );
  for (const [person, role] of [
    [boss, "owner"],
    [clerk, "member"],
  ] as const) {
    await signedInFrom(person, "198.51.100.2");
    await t.owner.query("insert into organisation_member (organisation_id, account_id, role) values ($1, $2, $3)", [
      made[0].id,
      person.id,
      role,
    ]);
  }
  const same = paper();
  await make.document(boss, "title", same);
  await make.document(clerk, "title", same);
  await findLinkedAccounts(make.worker);
  expect(await cases(boss, clerk)).toEqual([]);
});

test("a device and a paper together are one case for both accounts, and nothing is done to them", async () => {
  const [one, two] = [await t.signIn("First name"), await t.signIn("Second name")];
  const same = paper();
  await make.document(one, "title", same);
  await make.document(two, "title", same);
  await findLinkedAccounts(make.worker);
  // The paper alone has a signal of its own.
  expect(await cases(one, two)).toEqual([]);
  await signedInFrom(one, "198.51.100.3");
  await signedInFrom(two, "198.51.100.3");
  await findLinkedAccounts(make.worker);
  await findLinkedAccounts(make.worker);
  const found = await cases(one, two);
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ score: 60, details: { reasons: ["device", "paper"] } });
  expect(
    await rows("select status from account where id = any($1) and status <> 'active'", [[one.id, two.id]]),
  ).toEqual([]);

  // A further reason comes to the open case, not beside it.
  for (const person of [one, two]) {
    const { offerId } = await make.live(person);
    await t.owner.query("update offer set description = $2, updated_at = now() where id = $1", [offerId, TEXT]);
  }
  await findLinkedAccounts(make.worker);
  const [grown, ...more] = await cases(one, two);
  expect(more).toEqual([]);
  expect(grown).toMatchObject({ score: 80, details: { reasons: ["device", "paper", "text"] } });

  const [reviewer] = await make.reviewers();
  const item = (await reviewer!.get("/staff/queues/signals")).body.items.find(
    (row: { id: string }) => row.id === grown.id,
  );
  expect(item.score).toBe(80);
  const said = await reviewer!.post(`/staff/signals/${grown.id}/decision`, {
    reason: "Two brothers, both came in",
    wrong: true,
  });
  expect(said.status).toBe(200);
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toHaveLength(1);
});

test("sellers of the same property may share its text and its deed", async () => {
  const [one, two] = [await t.signIn("Broker one"), await t.signIn("Broker two")];
  for (const person of [one, two]) await signedInFrom(person, "198.51.100.4");
  const made = [await make.live(one), await make.live(two)];
  await t.owner.query("update offer set description = $2, property_id = $3, updated_at = now() where id = any($1)", [
    made.map((offer) => offer.offerId),
    `${TEXT} Sold by two.`,
    made[0]!.propertyId,
  ]);
  // The cards of the test people are all the same file.
  await t.owner.query(
    "update document set content_hash = sha256(id::text::bytea) where kind = 'identity' and account_id = any($1)",
    [[one.id, two.id]],
  );
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toEqual([]);
});

test("a text that very many sellers use links nobody, and one of a few still does", async () => {
  const text = (words: string) => `${TEXT} ${words}`;
  const [one, two] = [await t.signIn("Copies one"), await t.signIn("Copies two")];
  const offers: string[] = [];
  for (const person of [one, two]) {
    await signedInFrom(person, "198.51.100.5");
    offers.push((await make.live(person)).offerId);
  }
  // The papers and photos of the test people are all the same files.
  await t.owner.query("update document set content_hash = sha256(id::text::bytea) where account_id = any($1)", [
    [one.id, two.id],
  ]);
  await t.owner.query("update media set sha256 = sha256(id::text::bytea) where offer_id = any($1)", [offers]);
  const { sellers } = settings.linked.text;
  const crowd = (count: number) =>
    t.owner.query(
      `with people as (insert into account (display_name, email_hash) select 'Crowd', sha256(gen_random_uuid()::text::bytea) from generate_series(1, $2::int) returning id),
         places as (insert into property select (jsonb_populate_record(null::property, to_jsonb(p) || jsonb_build_object('id', people.id))).*
           from property p, people where p.id = (select property_id from offer where id = $1) returning id)
       insert into offer select (jsonb_populate_record(null::offer, to_jsonb(o) ||
         jsonb_build_object('id', uuidv7(), 'seller_id', places.id, 'property_id', places.id))).*
       from offer o, places where o.id = $1`,
      [offers[0], count],
    );
  const say = (words: string) =>
    t.owner.query("update offer set description = $2, updated_at = now() where id = any($1)", [offers, text(words)]);

  await say("From the paper.");
  await crowd(sellers - 2);
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toEqual([]);

  await say("Ours alone.");
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toMatchObject([{ score: 40, details: { reasons: ["device", "text"] } }]);
});

test("a picture that very many sellers use links nobody, and one of a few still does", async () => {
  const [one, two] = [await t.signIn("Plan one"), await t.signIn("Plan two")];
  const offers: string[] = [];
  for (const person of [one, two]) {
    await signedInFrom(person, "198.51.100.6");
    offers.push((await make.live(person)).offerId);
  }
  await t.owner.query("update document set content_hash = sha256(id::text::bytea) where account_id = any($1)", [
    [one.id, two.id],
  ]);
  const show = (words: string) =>
    t.owner.query("update media set sha256 = sha256($2::text::bytea), created_at = now() where offer_id = any($1)", [
      offers,
      words,
    ]);

  await show("The plan of the builder");
  await t.owner.query(
    `with people as (insert into account (display_name, email_hash) select 'Crowd', sha256(gen_random_uuid()::text::bytea) from generate_series(1, $2::int) returning id),
       places as (insert into property select (jsonb_populate_record(null::property, to_jsonb(p) || jsonb_build_object('id', people.id))).*
         from property p, people where p.id = (select property_id from offer where id = $1) returning id),
       copies as (insert into offer select (jsonb_populate_record(null::offer, to_jsonb(o) ||
         jsonb_build_object('id', places.id, 'seller_id', places.id, 'property_id', places.id))).*
         from offer o, places where o.id = $1 returning id)
     insert into media (offer_id, kind, state, position, sha256)
     select id, 'photo', 'ready', 0, sha256('The plan of the builder') from copies`,
    [offers[0], settings.linked.picture.sellers - 2],
  );
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toEqual([]);

  await show("Our own kitchen");
  await findLinkedAccounts(make.worker);
  expect(await cases(one, two)).toMatchObject([{ score: 45, details: { reasons: ["device", "picture"] } }]);
});

test("the look every three months shows what was wrong, and is noted", async () => {
  const admin = await t.signIn("Admin");
  await t.makeStaff(admin.id, "admin");
  const { body } = await admin.get("/staff/signals/review");
  expect(body.due).toBe(true);
  expect(body.kinds.find((row: { kind: string }) => row.kind === "linked_accounts")).toMatchObject({
    raised: 3,
    decided: 1,
    wrong: 1,
  });
  expect(body.reasons).toContainEqual({ reason: "paper", decided: 1, wrong: 1 });
  await admin.post("/staff/signals/review", { reason: "Paper counts for less from now on" });
  expect((await admin.get("/staff/signals/review")).body.due).toBe(false);
});

test("of two reviewers who decide one signal at once only the first is kept", async () => {
  const pair = await make.reviewers();
  const person = await t.signIn("Decided twice");
  const {
    rows: [signal],
  } = await t.owner.query(
    "insert into fraud_signal (kind, account_id, fingerprint) values ('same_message', $1, 'twice') returning id",
    [person.id],
  );
  const holder = await t.owner.connect();
  try {
    await holder.query("begin");
    await holder.query("select 1 from fraud_signal where id = $1 for update", [signal.id]);
    const replies = pair.map((who, at) =>
      who.post(`/staff/signals/${signal.id}/decision`, { reason: `Decided by ${at}`, wrong: at === 1 }),
    );
    const waiting = async () =>
      // Not asked by the holder: inside its transaction the answer never changes.
      (
        await t.owner.query(
          "select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()",
        )
      ).rows[0].n;
    await expect.poll(waiting, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    await holder.query("commit");
    const statuses = (await Promise.all(replies)).map(({ status }) => status);
    expect([...statuses].sort((a, b) => a - b)).toEqual([200, 409]);
    const { rows } = await t.owner.query("select note from fraud_signal where id = $1", [signal.id]);
    expect(rows[0].note).toBe(`Decided by ${statuses.indexOf(200)}`);
  } finally {
    holder.release();
  }
});

test("the same words of one day are one case, also when a run comes after midnight", async () => {
  const seller = await t.signIn("Writes to all");
  const { offerId } = await make.live(seller);
  const body = "Please come and see this house before Sunday.";
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) {
    const buyer = await t.signIn(`Reader ${i}`);
    const chat = await buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Hi" },
    });
    const id = crypto.randomUUID();
    expect((await seller.post(`/conversations/${chat.body.id}/messages`, { id, body })).status).toBe(201);
    ids.push(id);
  }
  const sent = (from: number, to: number, when: string) =>
    t.owner.query(
      `update message set sent_at = (date_trunc('day', now() at time zone 'Asia/Kolkata') + $2::interval) at time zone 'Asia/Kolkata'
       where id = any($1::uuid[])`,
      [ids.slice(from, to), when],
    );
  const names = async () =>
    (
      await rows("select fingerprint from fraud_signal where kind = 'same_message' and account_id = $1", [seller.id])
    ).map((row) => row.fingerprint as string);
  // Four late one evening and four early the next morning are not eight on one day.
  await sent(0, 4, "-1 minute");
  await sent(4, 8, "0 minutes");
  await findSignals(make.worker);
  expect(await names()).toEqual([]);
  // Whatever the hour of the run, the case is named by the day of the messages.
  await sent(0, 8, "-10 hours");
  await findSignals(make.worker);
  await findSignals(make.worker);
  const [{ day }] = await rows("select ((now() at time zone 'Asia/Kolkata')::date - 1)::text as day");
  const found = await names();
  expect(found).toHaveLength(1);
  expect(found[0]!.endsWith(`|${day}`)).toBe(true);
});
