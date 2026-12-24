import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../../src/clock.ts";
import { deleteOldChats } from "../../src/clock.ts";
import { dailyLog, deleteOldLogs } from "../../src/log-files.ts";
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
  await deleteOldChats(make.worker);
  expect(await left()).toBe(1);
  await t.owner.query(
    "update complaint set resolved_at = now() - interval '14 months', outcome = 'upheld' where conversation_id = $1",
    [chat],
  );
  await deleteOldChats(make.worker);
  expect(await left()).toBe(0);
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
