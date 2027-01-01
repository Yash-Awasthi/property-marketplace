import { afterAll, beforeAll, expect, test } from "vitest";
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

test("reviewers cannot decide about themselves", async () => {
  const [, two] = await make.reviewers();
  const made = await two.post("/me/verifications", {
    kind: "identity",
    documentId: await make.document(two, "identity"),
  });
  const decision = await two.post(`/staff/verifications/${made.body.id}/decision`, {
    result: "passed",
    reason: "It is me",
  });
  expect(decision.status).toBe(403);
});

/** Waiting signals, all made in one moment, so only the key tells them apart. */
async function signals(about: string, count: number): Promise<string[]> {
  const { rows } = await t.owner.query(
    `insert into fraud_signal (kind, account_id, fingerprint)
     select 'same_number', $1, gen_random_uuid()::text from generate_series(1, $2) returning id`,
    [about, count],
  );
  return rows.map((row) => row.id);
}

const waiting = async (who: Client, name: string) =>
  (await who.get("/staff/queues")).body.items.find((item: { name: string }) => item.name === name).waiting;

async function every(who: Client, name: string) {
  const items: { caseId: string; claimedByName: string | null }[] = [];
  let after = "";
  do {
    const { body } = await who.get(`/staff/queues/${name}${after && `?after=${after}`}`);
    items.push(...body.items);
    after = body.next;
  } while (after);
  return items;
}

const claim = (who: Client, id: string, body: object = {}) => who.post(`/staff/queues/signals/${id}/claim`, body);

test("a list of listings can be read by price and by city", async () => {
  const [one] = await make.reviewers();
  const seller = await t.signIn("Three prices");
  const ids: string[] = [];
  for (const lakh of [30, 90, 60]) {
    const { offerId } = await make.live(seller);
    await t.owner.query("update offer set price_paise = $2 where id = $1", [offerId, lakh * 100_000_00]);
    ids.push(offerId);
  }
  await t.owner.query(
    "update offer_check set result = 'pending', decided_by = null where offer_id = any($1) and kind = 'location'",
    [ids],
  );
  const read = async (query: string) =>
    (await one.get(`/staff/queues/offers?${query}`)).body.items
      .map((row: { offerId: string }) => row.offerId)
      .filter((id: string) => ids.includes(id));
  expect(await read("")).toEqual(ids);
  expect(await read("sort=price")).toEqual([ids[1], ids[2], ids[0]]);
  const { rows } = await t.owner.query(
    "select coalesce(l.parent_id, l.id) as city from offer o join property p on p.id = o.property_id join locality l on l.id = p.locality_id where o.id = $1",
    [ids[0]],
  );
  expect(await read(`sort=price&city=${rows[0].city}`)).toHaveLength(3);
  expect(await read("city=00000000-0000-4000-8000-000000000000")).toEqual([]);
  expect((await one.get("/staff/queues/verifications?sort=price")).status).toBe(400);
});

test("the number beside a queue is the number of rows in its pages", async () => {
  const [one] = await make.reviewers();
  const seller = await t.signIn("Many signals");
  const made = await signals(seller.id, 55);
  const page = (await one.get("/staff/queues/signals")).body;
  expect(page.items).toHaveLength(50);
  expect(page.next).toEqual(expect.any(String));
  const all = await every(one, "signals");
  expect(new Set(all.map((row) => row.caseId)).size).toBe(all.length);
  expect(all.map((row) => row.caseId)).toEqual(expect.arrayContaining(made));
  expect(await waiting(one, "signals")).toBe(all.length);
  expect((await one.get("/staff/queues/signals?after=nonsense")).status).toBe(400);
});

test("a case belongs to one person until it is released, ends or is taken over", async () => {
  const [one, two] = await make.reviewers();
  const admin = await make.staffMember("admin", "Queue admin");
  const [id] = (await signals((await t.signIn("Claimed about")).id, 1)) as [string];

  const both = await Promise.all([claim(one, id), claim(two, id)]);
  expect(both.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const [winner, loser] = both[0]!.status === 200 ? [one, two] : [two, one];
  expect(both.find((reply) => reply.status === 409)!.body.code).toBe("CLAIMED");
  expect((await claim(winner, id)).status).toBe(200);
  const row = (await every(loser, "signals")).find((item) => item.caseId === id);
  expect(row!.claimedByName).toEqual(expect.stringContaining("Reviewer"));

  const decide = { reason: "Looked at it" };
  expect((await loser.post(`/staff/signals/${id}/decision`, decide)).body.code).toBe("CLAIMED");
  expect((await loser.delete(`/staff/queues/signals/${id}/claim`)).body.code).toBe("CLAIMED");
  expect((await claim(loser, id, { takeOver: true })).status).toBe(403);
  expect((await claim(admin, id, { takeOver: true })).status).toBe(200);
  expect((await claim(winner, id)).body.code).toBe("CLAIMED");
  expect((await admin.delete(`/staff/queues/signals/${id}/claim`)).status).toBe(204);

  expect((await claim(winner, id)).status).toBe(200);
  await t.owner.query("update queue_claim set ends_at = now() - interval '1 second' where case_id = $1", [id]);
  expect((await claim(loser, id)).status).toBe(200);
  expect((await loser.post(`/staff/signals/${id}/decision`, decide)).status).toBe(200);
  expect((await claim(loser, id)).status).toBe(404);
  const taken = (await admin.get("/staff/audit?action=claim.take_over")).body.items;
  expect(taken).toHaveLength(1);
});

test("a paper that needs a careful look comes first", async () => {
  const [one] = await make.reviewers();
  const ask = async (name: string) => {
    const person = await t.signIn(name);
    const documentId = await make.document(person, "identity");
    const made = await person.post("/me/verifications", { kind: "identity", documentId });
    return { id: made.body.id as string, documentId };
  };
  const older = await ask("Clear paper");
  const newer = await ask("Unclear paper");
  await t.owner.query("update document set look_first = (id = $1) where id = any($2)", [
    newer.documentId,
    [older.documentId, newer.documentId],
  ]);
  const ids = (await every(one, "verifications")).map((row) => row.caseId);
  expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
});

test("an offer with only edited photos waits in the offer queue", async () => {
  const [one] = await make.reviewers();
  const { offerId } = await make.live(await t.signIn("Project seller"));
  await t.owner.query(
    "update offer_check set result = 'pending', reason = 'only_edited_photos' where offer_id = $1 and kind = 'media'",
    [offerId],
  );
  expect((await every(one, "offers")).map((row) => row.caseId)).toContain(offerId);
});

test("looks at queues and payments are recorded", async () => {
  const admin = await make.staffMember("admin", "Audit admin");
  const support = await make.staffMember("support", "Audit support");
  const person = await t.signIn("Looked at");
  await support.get("/staff/queues/data-requests");
  expect((await support.get(`/staff/accounts/${person.id}/payments`)).status).toBe(403);
  expect((await admin.get(`/staff/accounts/${person.id}/payments`)).status).toBe(200);
  const rows = async (query: string) => (await admin.get(`/staff/audit?${query}`)).body.items;
  expect(await rows(`action=payment.read&subject=${person.id}`)).toHaveLength(1);
  expect((await rows(`action=queue.read&actor=${support.id}`))[0].details).toEqual({ queue: "data-requests" });
});
