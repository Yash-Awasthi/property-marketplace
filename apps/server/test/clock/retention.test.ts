import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { countOldData, deleteOldData } from "../../src/clock/retention.ts";
import * as clock from "../../src/clock.ts";
import { load, save, stores } from "../../src/files.ts";
import { dailyLog, deleteOldLogs } from "../../src/log-files.ts";
import { RULES, tableName } from "../../src/retention.ts";
import { removeFiles } from "../../src/take-down.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const startChat = async (buyer: Client) => {
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  return chat.body.id as string;
};

test("papers are deleted after their time, unless a case holds them", async () => {
  const person = await t.signIn("Papers");
  const [old, held] = [await make.document(person), await make.document(person)];
  await t.owner.query("update document set delete_after = now() - interval '1 day' where account_id = $1", [person.id]);
  await t.owner.query("update document set held_for_case = $2 where id = $1", [held, crypto.randomUUID()]);
  await clock.deleteOldData(make.worker);
  expect((await person.get(`/documents/${old}/link`)).status).toBe(404);
  expect((await person.get(`/documents/${held}/link`)).status).toBe(200);
});

test("an offer's papers stay until a year after it ends, checked or not", async () => {
  const seller = await t.signIn("Papers of an offer");
  const offer = await make.live(seller);
  const { rows } = await t.owner.query("select document_id as id from authority where offer_id = $1", [offer.offerId]);
  const paper = rows[0].id as string;
  const unchecked = await make.document(seller);
  const left = async () => {
    await clock.deleteOldData(make.worker);
    const links = [paper, unchecked].map(async (id) => (await seller.get(`/documents/${id}/link`)).status === 200);
    return Promise.all(links);
  };
  await t.owner.query("update document set delete_after = now() - interval '1 day' where id = $1", [paper]);
  expect(await left()).toEqual([true, true]);
  await t.owner.query("update document set created_at = now() - interval '2 years' where id = $1", [unchecked]);
  await seller.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
  expect(await left()).toEqual([true, false]);
  // History cannot be edited, so its guard is off for this one statement.
  await t.owner.query(`alter table offer_event disable trigger user;
    update offer_event set recorded_at = now() - interval '2 years' where offer_id = '${offer.offerId}';
    alter table offer_event enable trigger user`);
  expect(await left()).toEqual([false, false]);
});

test("chats end a year after the last message, but not while a report is open", async () => {
  const buyer = await t.signIn("Old Chat Buyer");
  const chat = await startChat(buyer);
  await t.owner.query("update message set sent_at = now() - interval '13 months' where conversation_id = $1", [chat]);
  await t.owner.query(
    `insert into complaint (category, subject_type, description, conversation_id, acknowledge_by, resolve_by)
     values ('fraud', 'message', 'Still open', $1, now(), now())`,
    [chat],
  );
  const left = async () =>
    (await t.owner.query("select 1 from message where conversation_id = $1", [chat])).rowCount as number;
  await deleteOldData(make.worker);
  expect(await left()).toBe(1);
  await t.owner.query(
    "update complaint set resolved_at = now() - interval '14 months', outcome = 'upheld' where conversation_id = $1",
    [chat],
  );
  await deleteOldData(make.worker);
  expect(await left()).toBe(0);
});

test("a deal from before a false listing does not count again when the report and its picture are gone", async () => {
  const person = await t.signIn("Had a false listing");
  const own = await make.live(person);
  const picture = await t.owner.query("select id from media where offer_id = $1 limit 1", [own.offerId]);
  const deals = async () =>
    (await t.owner.query("select deals from confirmed_deals($1)", [person.id])).rows[0].deals as number;
  await t.owner.query(
    `insert into deal (offer_id, seller_id, reason, seller_said, by_paper, confirmed_at, counts)
     values ($1, $2, 'let', 'yes', true, now() - interval '20 months', true)`,
    [own.offerId, person.id],
  );
  expect(await deals()).toBe(1);
  await t.owner.query(
    `insert into complaint (category, subject_type, subject_id, description, acknowledge_by, resolve_by, resolved_at, outcome)
     values ('false_photo', 'media', $1, 'Not this house', now(), now(), now() - interval '13 months', 'upheld')`,
    [picture.rows[0].id],
  );
  expect(await deals()).toBe(0);
  await t.owner.query("delete from media where id = $1", [picture.rows[0].id]);
  expect(await deals()).toBe(0);
  await deleteOldData(make.worker);
  expect((await t.owner.query("select 1 from complaint where against_id = $1", [person.id])).rowCount).toBe(0);
  expect(await deals()).toBe(0);
  await t.owner.query("update deal set confirmed_at = now() where seller_id = $1", [person.id]);
  expect(await deals()).toBe(1);
});

test("reports and looked-up land records end after a year, but not while an appeal is open", async () => {
  const report = async (months: number) =>
    (
      await t.owner.query(
        `insert into complaint (category, subject_type, description, acknowledge_by, resolve_by, resolved_at, outcome)
         values ('other', 'service', 'Old report', now(), now(), now() - make_interval(months => $1), 'upheld') returning id`,
        [months],
      )
    ).rows[0].id as string;
  const [old, recent, appealed] = [await report(13), await report(11), await report(13)];
  await t.owner.query(
    "insert into complaint_appeal (complaint_id, raised_by, reason, first_reviewer) values ($1, $2, 'Look again', $2)",
    [appealed, seller.id],
  );
  const { rows } = await t.owner.query(
    `insert into land_record (property_id, source, record, fetched_at)
     select property_id, 'register', '{}', now() - make_interval(months => m) from offer, unnest(array[13, 11]) m
     where offer.id = $1 returning id`,
    [offerId],
  );
  await deleteOldData(make.worker);
  const reports = await t.owner.query("select id from complaint where id = any($1)", [[old, recent, appealed]]);
  expect(reports.rows.map((row): string => row.id).sort()).toEqual([recent, appealed].sort());
  const records = await t.owner.query("select id from land_record where id = any($1)", [rows.map((row) => row.id)]);
  expect(records.rowCount).toBe(1);
});

test("every table has a period or a reason to stay", async () => {
  const { rows } = await t.owner.query(
    "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
  );
  expect(Object.keys(RULES).map(tableName).sort()).toEqual(rows.map((row): string => row.name).sort());
});

/** Stops the deleting for one person, as an order does. */
async function hold(accountId: string) {
  const { rows } = await t.owner.query(
    `insert into legal_order (kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by)
     values ('court', 'Court of Raipur', 'R/1', 'Keep everything', 'other', null, now(), now() + interval '1 day', $1) returning id`,
    [accountId],
  );
  await t.owner.query("insert into legal_hold (order_id, account_id) values ($1, $2)", [rows[0].id, accountId]);
}

/** A row of each kind, made at a time that is given. $1 is the account, $2 the time, $3 the offer. */
const EDGES: [table: string, period: string, insert: string][] = [
  [
    "notification",
    "1 year",
    "insert into notification (account_id, created_at, dedupe_key, channel, template, topic, data) values ($1, $2::text::timestamptz, 'edge' || $2::text, 'site', 'legal_order', 'security', jsonb_build_object('offer', $3::text))",
  ],
  [
    "security_event",
    "1 year",
    "insert into security_event (account_id, recorded_at, kind, details) values ($1, $2, 'edge', jsonb_build_object('offer', $3::text))",
  ],
  [
    "session",
    "1 year",
    "insert into session (account_id, expires_at, token_hash) values ($1::text::uuid, $2::text::timestamptz, sha256(convert_to($1::text || $2::text || $3::text, 'UTF8')))",
  ],
  [
    "sale_report",
    "1 year",
    "insert into sale_report (reported_by, owner_id, created_at, answered_at, answer_by, answer, reason, offer_id) values ((select id from account where id <> $1 limit 1), $1, $2, $2, $2, 'no', 'sold', $3)",
  ],
  [
    "fraud_signal",
    "1 year",
    "insert into fraud_signal (account_id, decided_at, decided_by, kind, offer_id, fingerprint) values ($1, $2::text::timestamptz, (select id from account where id <> $1 limit 1), 'odd_price', $3, 'edge' || $2::text)",
  ],
];

test.each(EDGES)("%s goes after %s, not a day before, and not while it is held", async (table, period, insert) => {
  const who = table === "sale_report" ? "owner_id" : "account_id";
  const rowsOf = async (person: Client) =>
    (await t.owner.query(`select 1 from ${table} where ${who} = $1`, [person.id])).rowCount as number;
  for (const held of [false, true]) {
    const person = await t.signIn(`Edge of ${table}`);
    await make.verify(person);
    const offer = await make.live(person);
    await t.owner.query(`delete from ${table} where ${who} = $1`, [person.id]);
    if (held) await hold(person.id);
    for (const more of ["-1 day", "1 day"]) {
      const { rows } = await t.owner.query("select (now() - $1::interval - $2::interval)::text as at", [period, more]);
      await t.owner.query(insert, [person.id, rows[0].at, offer.offerId]);
    }
    await deleteOldData(make.worker);
    expect(await rowsOf(person)).toBe(held ? 2 : 1);
  }
});

test("a held chat message goes after ninety days, but not while an order or an open report needs its chat", async () => {
  const [free, ordered, reported] = [
    await t.signIn("Held Free"),
    await t.signIn("Held Ordered"),
    await t.signIn("Held Reported"),
  ];
  const keys = new Map<string, string>();
  for (const who of [free, ordered, reported]) {
    const chat = await startChat(who);
    const id = crypto.randomUUID();
    await who.post(`/conversations/${chat}/messages`, { id, body: "Call 98765 43210" });
    keys.set(who.id, id);
    if (who === reported) {
      await t.owner.query(
        `insert into complaint (category, subject_type, description, conversation_id, acknowledge_by, resolve_by)
         values ('fraud', 'message', 'Still open', $1, now(), now())`,
        [chat],
      );
    }
  }
  await hold(ordered.id);
  await t.owner.query("update held_message set created_at = now() - interval '91 days' where id = any($1)", [
    [...keys.values()],
  ]);
  await deleteOldData(make.worker);
  const left = await t.owner.query("select id from held_message where id = any($1)", [[...keys.values()]]);
  expect(left.rows.map((row): string => row.id).sort()).toEqual([keys.get(ordered.id)!, keys.get(reported.id)!].sort());
});

test("clearing one month of the security log leaves the rows of other months and of held accounts", async () => {
  const [person, held] = [await t.signIn("Logged person"), await t.signIn("Logged and held")];
  await hold(held.id);
  await t.owner.query("delete from security_event");
  for (const months of [14, 13, 6]) {
    await t.owner.query(
      `do $$ declare month timestamptz := date_trunc('month', now() - interval '${months} months'); begin
         execute format('create table parts.security_event_test_${months} partition of security_event for values from (%L) to (%L)',
           month, month + interval '1 month');
       end $$`,
    );
  }
  // The first rows of every month lie at the same places inside their parts.
  for (const [who, months] of [
    [person, 14],
    [person, 13],
    [person, 6],
    [person, 0],
    [held, 14],
    [held, 0],
  ] as const) {
    await t.owner.query(
      `insert into security_event (account_id, kind, recorded_at)
       select $1, 'month', now() - make_interval(months => $2) from generate_series(1, 5)`,
      [who.id, months],
    );
  }
  const { rows: parts } = await t.owner.query("select count(distinct tableoid)::int as n from security_event");
  expect(parts[0].n).toBe(4);
  await deleteOldData(make.worker);
  const { rows } = await t.owner.query(
    `select account_id = $1 as held, round(extract(epoch from now() - recorded_at) / 2629800)::int as months, count(*)::int as n
     from security_event group by 1, 2 order by 1, 2`,
    [held.id],
  );
  expect(rows).toEqual([
    { held: false, months: 0, n: 5 },
    { held: false, months: 6, n: 5 },
    { held: true, months: 0, n: 5 },
    { held: true, months: 14, n: 5 },
  ]);
});

test("the photos and words of an ended offer go after a year, unless the property is in dispute", async () => {
  const person = await t.signIn("Ended a year ago");
  await make.verify(person);
  for (const frozen of [true, false]) {
    const offer = await make.live(person);
    const { rows } = await t.owner.query("select id from media where offer_id = $1", [offer.offerId]);
    expect(rows.length).toBeGreaterThan(0);
    await save(`public/${rows[0].id}/edge`, Buffer.from("photo"));
    await person.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
    await deleteOldData(make.worker);
    const left = async () =>
      (await t.owner.query("select 1 from media where offer_id = $1", [offer.offerId])).rowCount as number;
    expect(await left()).toBe(rows.length);

    await t.owner.query(`alter table offer_event disable trigger user;
      update offer_event set recorded_at = now() - interval '13 months' where offer_id = '${offer.offerId}';
      alter table offer_event enable trigger user`);
    if (frozen) {
      await t.owner.query(
        "update property set status = 'frozen' where id = (select property_id from offer where id = $1)",
        [offer.offerId],
      );
    }
    await deleteOldData(make.worker);
    const words = await t.owner.query("select description from offer where id = $1", [offer.offerId]);
    expect(await left()).toBe(frozen ? rows.length : 0);
    expect(words.rows[0].description === "").toBe(!frozen);
    if (!frozen) await expect(load(`public/${rows[0].id}/edge`)).rejects.toThrow();
  }
});

test("ninety days after a sale one small photo is left, and after a letting all stay", async () => {
  const person = await t.signIn("Sold in spring");
  await make.verify(person);
  for (const reason of ["sold", "let"]) {
    const offer = await make.live(person);
    const photos = async () =>
      (await t.owner.query("select id, variants from media where offer_id = $1 order by position, id", [offer.offerId]))
        .rows;
    const before = await photos();
    expect(before.length).toBeGreaterThan(1);
    const first = before[0].id;
    const sizes = [480, 960, 1600].map((width) => ({ width, height: width, url: `/v1/files/${first}/${width}.webp` }));
    await t.owner.query("update media set variants = $2 where id = $1", [first, JSON.stringify(sizes)]);
    for (const { width } of sizes) await save(`public/${first}/${width}.webp`, Buffer.from("photo"));
    await person.post(`/offers/${offer.offerId}/close`, { reason: "sold" });
    if (reason === "let") await t.owner.query("update offer set closed_reason = 'let' where id = $1", [offer.offerId]);
    const age = (days: number) =>
      t.owner.query(`alter table offer_event disable trigger user;
        update offer_event set recorded_at = now() - interval '${days} days' where offer_id = '${offer.offerId}';
        alter table offer_event enable trigger user`);
    await age(80);
    await deleteOldData(make.worker);
    expect(await photos()).toHaveLength(before.length);
    await age(100);
    await deleteOldData(make.worker);
    if (reason === "let") {
      expect(await photos()).toHaveLength(before.length);
      continue;
    }
    expect(await photos()).toEqual([{ id: first, variants: [sizes[0]] }]);
    expect((await load(`public/${first}/480.webp`)).toString()).toBe("photo");
    await expect(load(`public/${first}/1600.webp`)).rejects.toThrow();
  }
});

test("files that the store would not remove are removed by the job saved with their rows", async () => {
  const person = await t.signIn("Store away");
  const paper = await make.document(person);
  await save(`incoming/${paper}`, Buffer.from("raw"));
  await t.owner.query("update document set created_at = now() - interval '8 days' where id = $1", [paper]);
  const away = vi.spyOn(stores.local, "remove").mockRejectedValue(new Error("the store is away"));
  try {
    await deleteOldData(make.worker);
  } finally {
    away.mockRestore();
  }
  expect((await t.owner.query("select 1 from document where id = $1", [paper])).rowCount).toBe(0);
  expect((await load(`incoming/${paper}`)).toString()).toBe("raw");
  const { rows } = await t.owner.query(
    "select data from pgboss.job where name = 'files.remove' and data -> 'files' ? $1",
    [`incoming/${paper}`],
  );
  expect(rows).toHaveLength(1);
  await removeFiles(rows[0].data);
  await removeFiles(rows[0].data);
  await expect(load(`incoming/${paper}`)).rejects.toThrow();
});

test("a paper nobody attached goes after a week, with its raw copy", async () => {
  const person = await t.signIn("Forgot the paper");
  const [old, young] = [await make.document(person), await make.document(person)];
  await save(`incoming/${old}`, Buffer.from("raw"));
  await t.owner.query("update document set created_at = now() - interval '8 days' where id = $1", [old]);
  await t.owner.query("update document set created_at = now() - interval '6 days' where id = $1", [young]);
  await deleteOldData(make.worker);
  const { rows } = await t.owner.query("select id from document where account_id = $1", [person.id]);
  expect(rows.map((row) => row.id)).toEqual([young]);
  await expect(load(`incoming/${old}`)).rejects.toThrow();
});

test("100,000 old rows go in one run, and the run saves its count", { timeout: 120_000 }, async () => {
  const person = await t.signIn("Many notices");
  await t.owner.query(
    `insert into notification (account_id, created_at, dedupe_key, channel, template, topic)
     select $1, now() - interval '2 years', 'many' || n, 'site', 'legal_order', 'security' from generate_series(1, 100000) n`,
    [person.id],
  );
  const counted = (await countOldData(make.worker)).find((row) => row.table === "notification");
  // Rows that a case holds are counted within the same bound.
  expect(counted?.state).toBe("on");
  expect(counted!.due + counted!.held).toBe(10_000);
  const left = async () =>
    Number(
      (
        await t.owner.query(
          "select count(*) as n from notification where account_id = $1 and dedupe_key like 'many%'",
          [person.id],
        )
      ).rows[0].n,
    );
  expect(await left()).toBe(100_000);
  await deleteOldData(make.worker);
  expect(await left()).toBe(0);
  const { rows } = await t.owner.query("select marker, details from system_run where name = 'retention'");
  expect(rows[0].marker).toBeNull();
  expect(rows[0].details.deleted.notification).toBeGreaterThanOrEqual(100_000);
});

test("a file whose check was given up is queued again, once", async () => {
  const person = await t.signIn("Scanner was away");
  const { rows } = await t.owner.query(
    `insert into document (account_id, kind, storage_key, state, created_at)
     values ($1, 'title', 'private/away', 'checking', now() - interval '2 hours') returning id`,
    [person.id],
  );
  await clock.checkFilesAgain(make.worker);
  await clock.checkFilesAgain(make.worker);
  const jobs = await t.owner.query("select 1 from pgboss.job where data ->> 'documentId' = $1", [rows[0].id]);
  expect(jobs.rowCount).toBe(1);
  await t.owner.query("update document set state = 'rejected' where id = $1", [rows[0].id]);
});

test("there is one log file a day, and old ones go", async () => {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-log-"));
  const quiet = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const log = dailyLog(folder, "api");
  log.write('{"a":1}\n');
  log.write('{"a":2}\n');
  await log.close();
  quiet.mockRestore();
  const today = `api-${new Date().toISOString().slice(0, 10)}.log`;
  expect(await readFile(join(folder, today), "utf8")).toBe('{"a":1}\n{"a":2}\n');
  await writeFile(join(folder, "api-2020-01-01.log"), "old");
  await writeFile(join(folder, "notes.txt"), "not ours");
  expect(await deleteOldLogs(folder, 366)).toBe(1);
  expect((await readdir(folder)).sort()).toEqual([today, "notes.txt"].sort());
  await rm(folder, { recursive: true, force: true });
});
