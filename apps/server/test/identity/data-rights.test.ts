import { readdir, utimes } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../../src/clock.ts";
import { DOWNLOAD } from "../../src/data-copy.ts";
import { env } from "../../src/env.ts";
import { stores } from "../../src/files.ts";
import { tableName } from "../../src/retention.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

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

const accountOf = async (id: string) =>
  (await t.owner.query("select status, delete_after, display_name, phone_hash from account where id = $1", [id]))
    .rows[0];

const chat = async (buyer: Client, offerId: string) => {
  const made = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it available?" },
  });
  return made.body.id as string;
};

/** The copy as the person gets it: asked for, made in the background, opened by a signed link. */
async function copyOf(person: Client) {
  const asked = await person.post("/me/data-requests", { kind: "download" });
  expect(asked.status).toBe(201);
  await clock.makeCopies(make.worker);
  const { url } = (await person.get(`/me/data-requests/${asked.body.id}/link`)).body;
  const file = await person.get(url.replace("/v1", ""));
  expect(file.status).toBe(200);
  return { id: asked.body.id as string, url: url.replace("/v1", "") as string, data: file.body };
}

/** Every address under which the public sees something of this offer. */
async function addresses(sellerId: string, offerId: string, propertyId: string) {
  const { rows } = await t.owner.query("select variants from media where offer_id = $1", [offerId]);
  const files = rows.flatMap((row) => row.variants.map((copy: { url: string }) => copy.url.replace("/v1", "")));
  expect(files.length).toBeGreaterThan(0);
  return [`/properties/${propertyId}`, `/sellers/${sellerId}`, ...(files as string[])];
}

const answers = (urls: string[]) => Promise.all(urls.map(async (url) => (await t.client().get(url)).status));

test("deleting hides everything at once, and signing in keeps the account", async () => {
  const seller = await t.signIn("Stays after all");
  const { offerId, propertyId } = await make.live(seller);
  const urls = await addresses(seller.id, offerId, propertyId);
  expect(await answers(urls)).toEqual(urls.map(() => 200));

  const asked = await seller.post("/me/data-requests", { kind: "delete" });
  expect(asked.status).toBe(201);
  const days = (Date.parse(asked.body.deleteAfter) - Date.now()) / 86_400_000;
  expect(Math.round(days)).toBe(7);
  expect((await seller.get("/me")).status).toBe(401);
  expect(await answers(urls)).toEqual(urls.map(() => 404));
  // Nothing is gone yet.
  await clock.endAccounts(make.worker);
  expect(await accountOf(seller.id)).toMatchObject({ status: "active", display_name: "Stays after all" });

  const back = await t.signIn("Stays after all", seller.phone);
  expect(back.id).toBe(seller.id);
  expect((await accountOf(seller.id)).delete_after).toBeNull();
  await clock.endAccounts(make.worker);
  expect(await make.statusOf(offerId)).toBe("live");
  expect(await answers(urls)).toEqual(urls.map(() => 200));
  const { items } = (await back.get("/me/data-requests")).body;
  expect(items[0]).toMatchObject({ kind: "delete", completedAt: expect.any(String) });
});

test("after the days to cancel, words, names, files and pages are gone", async () => {
  const seller = await t.signIn("Goes for good");
  const buyer = await t.signIn("Buyer who stays");
  const { offerId, propertyId } = await make.live(seller);
  const conversationId = await chat(buyer, offerId);
  const urls = await addresses(seller.id, offerId, propertyId);
  const paper = await make.document(seller);
  const copy = await copyOf(seller);
  await seller.put("/me/nominee", { name: "Asha", relation: "Sister", contact: "asha@example.test" });
  await seller.post("/me/data-requests", { kind: "delete" });
  await make.finishDeletion(seller.id);

  expect(await answers(urls)).toEqual(urls.map(() => 404));
  for (const url of [copy.url, `/documents/${paper}/link`]) {
    expect((await seller.get(url)).status).toBe(401);
    expect((await buyer.get(url)).status).toBe(404);
  }
  expect(await accountOf(seller.id)).toMatchObject({
    status: "deleted",
    display_name: "Deleted user",
    phone_hash: null,
  });
  const left = async (sql: string) => (await t.owner.query(sql, [seller.id])).rowCount;
  expect(await left("select 1 from media m join offer o on o.id = m.offer_id where o.seller_id = $1")).toBe(0);
  expect(await left("select 1 from offer where seller_id = $1 and (description <> '' or status <> 'closed')")).toBe(0);
  expect(await left("select 1 from contact_change where account_id = $1")).toBe(0);
  expect(await left("select 1 from data_request where account_id = $1 and file_key is not null")).toBe(0);
  // What the retention list keeps for a time is still there, and so is the buyer's chat.
  expect(await left("select 1 from nominee where account_id = $1")).toBe(1);
  expect((await buyer.get(`/conversations/${conversationId}/messages`)).status).toBe(200);
});

test.each(["complaint", "order", "frozen"])(
  "the sweep leaves what a case (%s) keeps of a deleted account",
  async (kind) => {
    const seller = await t.signIn(`Goes during a case of kind ${kind}`);
    const { offerId, propertyId } = await make.live(seller);
    const { rows: media } = await t.owner.query("select id from media where offer_id = $1", [offerId]);
    const cases: Record<string, [string, unknown[]]> = {
      complaint: [
        `insert into complaint (category, subject_type, subject_id, description, acknowledge_by, resolve_by)
       values ('fraud', 'offer', $1, 'Still open', now(), now())`,
        [offerId],
      ],
      order: [
        `insert into legal_order (kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by)
       values ('court', 'Court of Raipur', 'R/2', 'Take it down', 'offer', $1, now(), now() + interval '1 day', $2)`,
        [offerId, seller.id],
      ],
      frozen: ["update property set status = 'frozen' where id = $1", [propertyId]],
    };
    await t.owner.query(...cases[kind]!);
    await seller.post("/me/data-requests", { kind: "delete" });
    await make.finishDeletion(seller.id);

    const folders = media.map(({ id }) => join(env.FILES_DIR, "held", id));
    const old = new Date(Date.now() - 3 * 86_400_000);
    const before = await Promise.all(folders.map((folder) => readdir(folder)));
    expect(before.flat().length).toBeGreaterThan(0);
    for (const [at, names] of before.entries()) {
      for (const name of names) await utimes(join(folders[at]!, name), old, old);
    }
    await clock.sweepFiles(make.worker);
    expect(await Promise.all(folders.map((folder) => readdir(folder)))).toEqual(before);
  },
);

test("deleting needs a fresh check", async () => {
  const person = await t.signIn("Old session");
  await t.owner.query(
    "update session set created_at = now() - interval '1 hour', fresh_until = null where account_id = $1",
    [person.id],
  );
  expect((await person.post("/me/data-requests", { kind: "delete" })).body.code).toBe("FRESH_CHECK");
  expect((await accountOf(person.id)).delete_after).toBeNull();
});

test("every table is in the download or has a reason for being left out", async () => {
  const { rows } = await t.owner.query(
    "select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
  );
  expect(Object.keys(DOWNLOAD).map(tableName).sort()).toEqual(rows.map((row): string => row.name).sort());
});

test("the copy holds all of 30,000 messages, both sides of a chat, and the papers", { timeout: 120_000 }, async () => {
  const seller = await t.signIn("Talks a lot");
  const buyer = await t.signIn("Asks a lot");
  const { offerId } = await make.live(seller);
  const conversationId = await chat(buyer, offerId);
  await t.owner.query(
    `insert into message (conversation_id, sequence, id, sender_id, kind, body)
     select $1, n, gen_random_uuid(), case when n % 2 = 0 then $2::uuid else $3::uuid end, 'text', 'Message ' || n
     from generate_series(2, 30000) n`,
    [conversationId, seller.id, buyer.id],
  );
  const { data } = await copyOf(seller);
  expect(data.messages).toHaveLength(30_000);
  expect(data.messages.filter((message: { mine: boolean }) => message.mine)).toHaveLength(15_000);
  expect(data.account.phone).toBe(seller.phone);
  expect(data.papers.every((paper: { file?: string }) => paper.file)).toBe(true);
  expect(data.securityEvents.length).toBeGreaterThan(0);
  expect(data.leftOut.length).toBeGreaterThan(0);
  for (const words of data.leftOut) expect(words).toMatchObject({ en: expect.any(String), hi: expect.any(String) });
});

test("a lost and a damaged paper are left out with a note, and the copy is still made", async () => {
  const person = await t.signIn("Lost papers");
  for (let i = 0; i < 3; i++) await make.document(person);
  const { rows } = await t.owner.query("select storage_key from document where account_id = $1 order by created_at", [
    person.id,
  ]);
  await stores.local.remove(rows[0].storage_key);
  await stores.local.put(rows[1].storage_key, Buffer.from("not what was written"));
  const { data } = await copyOf(person);
  expect(data.papers.filter((paper: { file?: string }) => paper.file)).toHaveLength(1);
  expect(data.leftOut.filter((words: { en: string }) => words.en.includes("could not be read"))).toHaveLength(1);
});

test("a copy is for its owner only, and ends after some days", async () => {
  const person = await t.signIn("Copy owner");
  const other = await t.signIn("Somebody else");
  const copy = await copyOf(person);
  expect((await other.get(copy.url)).status).toBe(404);
  expect((await other.get(`/me/data-requests/${copy.id}/link`)).status).toBe(404);
  await t.owner.query("update data_request set file_ends_at = now() - interval '1 minute' where id = $1", [copy.id]);
  await clock.makeCopies(make.worker);
  expect((await person.get(copy.url)).status).toBe(404);
  expect((await person.get("/me/data-requests")).body.items[0]).toMatchObject({ ready: false });
});

test("a copy that is ready only after its account ended is not kept", async () => {
  const person = await t.signIn("Leaves during the copy");
  const { id } = (await person.post("/me/data-requests", { kind: "download" })).body;
  const { put } = stores.local;
  const save = vi.spyOn(stores.local, "put").mockImplementationOnce(async (...file) => {
    await put(...file);
    await t.owner.query("update data_request set completed_at = now() where id = $1", [id]);
  });
  await clock.makeCopies(make.worker);
  save.mockRestore();
  const { rows } = await t.owner.query("select file_key from data_request where id = $1", [id]);
  expect(rows).toEqual([{ file_key: null }]);
  await expect(stores.local.size(`private/exports/${id}`)).rejects.toThrow();
});

test("a correction names the field and value, and staff apply it or refuse it", async () => {
  const person = await t.signIn("Wrong Name");
  const support = await t.signIn("Support for corrections");
  await t.makeStaff(support.id, "support");
  expect((await person.post("/me/data-requests", { kind: "correct" })).body.problems).toMatchObject({
    field: { code: "needed" },
    value: { code: "needed" },
  });
  const ask = async (value: string) =>
    (await person.post("/me/data-requests", { kind: "correct", field: "name", value })).body.id as string;
  const complete = (id: string, more: object = {}) =>
    support.post(`/staff/data-requests/${id}/complete`, { reason: "Seen on the paper", ...more });

  const refused = await ask("Another Name");
  expect((await complete(refused)).body.problems).toMatchObject({ result: { code: "needed" } });
  expect((await complete(refused, { result: "refused" })).status).toBe(200);
  expect((await accountOf(person.id)).display_name).toBe("Wrong Name");

  const applied = await ask("Right Name");
  expect((await complete(applied, { result: "applied" })).status).toBe(200);
  expect((await accountOf(person.id)).display_name).toBe("Right Name");
  expect((await complete(applied, { result: "applied" })).body.code).toBe("WRONG_STEP");
  const { items } = (await person.get("/me/data-requests")).body;
  expect(items[0]).toMatchObject({ field: "name", result: "applied", note: "Seen on the paper" });

  const copy = await person.post("/me/data-requests", { kind: "download" });
  expect((await complete(copy.body.id)).body.code).toBe("WRONG_STEP");
});

test("a corrected number is checked by a reviewer before it counts", async () => {
  const [person, support] = [await t.signIn("Broker with a typo"), await t.signIn("Support for numbers")];
  await t.makeStaff(support.id, "support");
  const paper = await make.document(person);
  await t.owner.query(
    `insert into verification (account_id, kind, provider, result, reference, document_id, checked_at, expires_at)
     values ($1, 'rera_agent', 'document_review', 'passed', 'OLD-1', $2, now(), now() + interval '1 year')`,
    [person.id, paper],
  );
  const correct = async (value: string) => {
    const asked = await person.post("/me/data-requests", { kind: "correct", field: "rera_agent_number", value });
    const done = await support.post(`/staff/data-requests/${asked.body.id}/complete`, {
      reason: "Typed wrongly",
      result: "applied",
    });
    expect(done.status).toBe(200);
  };
  const checks = async () =>
    (
      await t.owner.query(
        "select reference, result, document_id = $2 as paper from verification where account_id = $1 order by created_at",
        [person.id, paper],
      )
    ).rows;
  await correct("NEW-2");
  expect(await checks()).toEqual([
    { reference: "OLD-1", result: "passed", paper: true },
    { reference: "NEW-2", result: "pending", paper: true },
  ]);
  // A reviewer who has the case open does not pass a number they did not see.
  await correct("NEW-3");
  expect(await checks()).toEqual([
    { reference: "OLD-1", result: "passed", paper: true },
    { reference: "NEW-2", result: "expired", paper: true },
    { reference: "NEW-3", result: "pending", paper: true },
  ]);
});

const wayBack = async (name: string, contact: string) => {
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact });
  return visitor.post("/auth/sessions", { contact, code: t.codeFor(contact), name, adult: true });
};

test("a banned person does not come back by deleting the account", async () => {
  const banned = await t.signIn("Banned");
  await t.owner.query("update account set status = 'suspended' where id = $1", [banned.id]);
  const appeal = await wayBack("Banned", banned.phone);
  expect(appeal.body.appealOnly).toBe(true);
  await t.owner.query("update account set delete_after = now() where id = $1", [banned.id]);
  await clock.endAccounts(make.worker);
  expect((await accountOf(banned.id)).status).toBe("deleted");
  expect((await wayBack("Same person", banned.phone)).body.code).toBe("ACCOUNT_CLOSED");

  // Nor by adding the number to another account.
  const other = await t.signIn("Second account");
  const asked = await other.post("/me/contacts", { contact: banned.phone });
  const change = await other.post(`/me/contacts/changes/${asked.body.id}`, { code: t.codeFor(banned.phone) });
  expect(change.body.code).toBe("ACCOUNT_CLOSED");

  await t.owner.query("update banned_contact set ends_at = now() - interval '1 minute'");
  await clock.deleteOldData(make.worker);
  expect((await t.owner.query("select 1 from banned_contact")).rowCount).toBe(0);
  expect((await wayBack("New holder of the number", banned.phone)).status).toBe(201);
});

test("who asks to leave again while the account is being kept leaves", async () => {
  const seller = await t.signIn("Changes the mind twice");
  const { offerId } = await make.live(seller);
  await seller.post("/me/data-requests", { kind: "delete" });
  const back = await t.signIn("Changes the mind twice", seller.phone);
  const { rows } = await t.owner.query("select id from media where offer_id = $1", [offerId]);
  const publicFiles = async () => {
    let count = 0;
    for (const { id } of rows) for await (const _ of stores.local.list(`public/${id}`)) count++;
    return count;
  };
  const move = stores.local.move;
  let asked = false;
  const spy = vi.spyOn(stores.local, "move").mockImplementation(async (from, to) => {
    await move(from, to);
    if (asked || !to.startsWith("public/")) return;
    asked = true;
    expect((await back.post("/me/data-requests", { kind: "delete" })).status).toBe(201);
  });
  try {
    await clock.endAccounts(make.worker);
  } finally {
    spy.mockRestore();
  }
  expect(asked).toBe(true);
  expect(await publicFiles()).toBe(0);
  const request = await t.owner.query(
    "select completed_at from data_request where account_id = $1 and kind = 'delete' and completed_at is null",
    [seller.id],
  );
  expect(request.rowCount).toBe(1);
  const told = await t.owner.query(
    "select 1 from notification where account_id = $1 and template = 'deletion_cancelled'",
    [seller.id],
  );
  expect(told.rowCount).toBe(0);
});

test("consent is yes, no or not asked, and not asked means no", async () => {
  const person = await t.signIn("Three answers");
  const alerts = async () =>
    (await person.get("/me/consents")).body.items.find((item: { purpose: string }) => item.purpose === "alerts");
  expect(await alerts()).toMatchObject({ given: false, answer: "not_asked" });
  await person.post("/me/consents", { purpose: "alerts", given: true });
  expect(await alerts()).toMatchObject({ given: true, answer: "yes" });
  await person.post("/me/consents", { purpose: "alerts", given: false });
  expect(await alerts()).toMatchObject({ given: false, answer: "no" });
});

test("a correction asked for before the account ended does not bring its name back", async () => {
  const person = await t.signIn("Leaves a request");
  const support = await t.signIn("Support after the end");
  await t.makeStaff(support.id, "support");
  const asked = await person.post("/me/data-requests", { kind: "correct", field: "name", value: "Real Name" });
  await person.post("/me/data-requests", { kind: "delete" });
  await make.finishDeletion(person.id);
  const complete = (result: string) =>
    support.post(`/staff/data-requests/${asked.body.id}/complete`, { reason: "Seen on the paper", result });
  expect((await complete("applied")).body.code).toBe("WRONG_STEP");
  expect((await accountOf(person.id)).display_name).toBe("Deleted user");
  expect((await complete("refused")).status).toBe(200);
});

test("an administrator does not delete the account while too few others stay", async () => {
  const names = ["First admin", "Second admin", "Third admin"];
  const [first, second, third] = (await Promise.all(names.map((name) => t.signIn(name)))) as [Client, Client, Client];
  const leave = (who: Client) => who.post("/me/data-requests", { kind: "delete" });
  for (const who of [first, second]) await t.makeStaff(who.id, "admin");
  expect(await leave(first)).toMatchObject({ status: 409, body: { code: "LAST_ADMIN" } });
  expect((await accountOf(first.id)).delete_after).toBeNull();
  expect((await first.get("/me/data-requests")).body.items).toEqual([]);

  await t.makeStaff(third.id, "admin");
  // Of two who leave at once, one stays.
  const replies = await Promise.all([leave(first), leave(second)]);
  expect(replies.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([201, 409]);
});

test("requests that wait for staff are limited in a day", async () => {
  const person = await t.signIn("Asks and asks");
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push((await person.post("/me/data-requests", { kind: "nominate" })).status);
  expect(statuses).toEqual([...Array(10).fill(201), 429]);
  expect((await person.post("/me/data-requests", { kind: "download" })).status).toBe(201);
});
