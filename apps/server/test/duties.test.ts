import { stat } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../src/clock.ts";
import { env } from "../src/env.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let one: Client;
let two: Client;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [one, two] = await make.reviewers();
  admin = await t.signIn("Duty admin");
  await t.makeStaff(admin.id, "admin");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const order = (subjectType: string, subjectId: string | null, more: object = {}) => ({
  kind: "court",
  authority: "District Court, Raipur",
  reference: "Case 12 of 2026",
  demand: "Remove the listing and keep its records",
  subjectType,
  subjectId,
  receivedAt: ago(0.1),
  ...more,
});
const noticesOf = async (id: string, template: string) =>
  (
    await t.owner.query("select channel, dedupe_key from notification where account_id = $1 and template = $2", [
      id,
      template,
    ])
  ).rows;
const there = (path: string) =>
  stat(join(env.FILES_DIR, path)).then(
    () => true,
    () => false,
  );

test("an order has three hours, removes the offer and keeps the evidence", async () => {
  const seller = await t.signIn("Ordered seller");
  const { offerId } = await make.live(seller);
  const made = await one.post("/staff/orders", order("offer", offerId));
  expect(made.status).toBe(201);
  const due = new Date(made.body.dueAt).getTime() - Date.now();
  expect(due / 3_600_000).toBeCloseTo(2.9, 1);
  const { items } = (await one.get("/staff/orders")).body;
  expect(items.find((row: { id: string }) => row.id === made.body.id).holds).toEqual([
    { accountId: seller.id, name: "Ordered seller" },
  ]);

  const { rows: photos } = await t.owner.query("select id from media where offer_id = $1 order by position", [offerId]);
  expect((await seller.delete(`/media/${photos[0].id}`)).status).toBe(204);
  // The seller sees it gone and the public cannot open it, but the file is kept.
  expect(await there(`public/${photos[0].id}`)).toBe(false);
  expect(await there(`held/${photos[0].id}`)).toBe(true);
  await clock.deleteOldData(make.worker);
  expect(await there(`held/${photos[0].id}`)).toBe(true);

  const body = { action: "removed", outcome: "Removed as the court asked" };
  expect((await two.post(`/staff/orders/${made.body.id}/decision`, body)).status).toBe(200);
  expect((await two.post(`/staff/orders/${made.body.id}/decision`, body)).body.code).toBe("WRONG_STEP");
  expect((await seller.get(`/offers/${offerId}`)).body.status).toBe("removed");
  expect((await noticesOf(seller.id, "legal_order")).length).toBeGreaterThan(0);

  // Ending the hold needs another person, and only then is anything deleted.
  expect((await one.delete(`/staff/orders/${made.body.id}/holds/${seller.id}`)).body.code).toBe("SECOND_PERSON");
  expect((await two.delete(`/staff/orders/${made.body.id}/holds/${seller.id}`)).status).toBe(204);
  await clock.deleteOldData(make.worker);
  expect(await there(`held/${photos[0].id}`)).toBe(false);
});

test("a removal order blocks the property for every seller until two people lift it", async () => {
  const seller = await t.signIn("Ordered owner");
  const { offerId, propertyId } = await make.live(seller);
  await seller.post(`/offers/${offerId}/close`, { reason: "withdrawn" });
  const made = await one.post("/staff/orders", order("property", propertyId, { secret: true }));
  const decision = { action: "removed", outcome: "Removed as the court asked" };
  await two.post(`/staff/orders/${made.body.id}/decision`, decision);
  expect(await make.statusOf(offerId)).toBe("removed");

  const list = (who: Client) =>
    who.post("/offers", {
      publicPlace: "1",
      intent: "sale",
      sellerRole: "owner",
      propertyId,
      terms: make.SALE,
    });
  const refused = await list(seller);
  expect(refused).toMatchObject({ status: 409, body: { code: "WRONG_STEP" } });
  expect(JSON.stringify(refused.body)).not.toMatch(/order|court/i);
  // One that was closed or a draft some other way is not opened again either.
  await t.owner.query("update offer set status = 'closed' where id = $1", [offerId]);
  expect((await seller.post(`/offers/${offerId}/reopen`)).body.code).toBe("WRONG_STEP");
  await t.owner.query("update offer set status = 'draft' where id = $1", [offerId]);
  expect((await seller.post(`/offers/${offerId}/submit`)).body.code).toBe("WRONG_STEP");

  const lift = `/staff/orders/${made.body.id}/lift`;
  const asked = await one.post(lift, { reference: "Case 40 of 2026", reason: "The court took it back" });
  expect(asked.status).toBe(201);
  const approval = `/staff/approvals/${asked.body.id}`;
  expect((await two.post(approval, { decision: "approved" })).body.code).toBe("NOT_ALLOWED");
  expect((await seller.post(`/offers/${offerId}/submit`)).body.code).toBe("WRONG_STEP");
  expect((await admin.post(approval, { decision: "approved" })).status).toBe(200);
  expect((await one.post(lift, { reference: "Case 41", reason: "Asked again" })).body.code).toBe("WRONG_STEP");
  // Nothing came back by itself.
  expect(await make.statusOf(offerId)).toBe("draft");
  expect((await seller.post(`/offers/${offerId}/submit`)).status).toBe(200);
});

test("a hold keeps papers and contacts past their time, and a secret order tells nobody", async () => {
  const person = await t.signIn("Held person");
  const paper = await make.document(person);
  const made = await one.post("/staff/orders", order("account", person.id, { kind: "police", secret: true }));
  await t.owner.query("update document set delete_after = now() - interval '1 day' where id = $1", [paper]);
  await person.post("/me/data-requests", { kind: "delete" });
  await make.finishDeletion(person.id);
  await t.owner.query("update account set deleted_at = now() - interval '2 years' where id = $1", [person.id]);
  await clock.deleteOldData(make.worker);
  const kept = async () =>
    (
      await t.owner.query(
        "select d.state, a.phone_encrypted is not null as contact from document d join account a on a.id = d.account_id where d.id = $1",
        [paper],
      )
    ).rows[0];
  expect(await kept()).toEqual({ state: "ready", contact: true });
  await one.post(`/staff/orders/${made.body.id}/decision`, {
    action: "information_given",
    outcome: "Sign-in records given by sealed cover",
  });
  expect(await noticesOf(person.id, "legal_order")).toEqual([]);
  await two.delete(`/staff/orders/${made.body.id}/holds/${person.id}`);
  await clock.deleteOldData(make.worker);
  expect(await kept()).toEqual({ state: "rejected", contact: false });
});

test("an order about one photo or a chat reaches the right people", async () => {
  const seller = await t.signIn("Photo seller");
  const buyer = await t.signIn("Photo buyer");
  const { offerId } = await make.live(seller);
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it free?" },
  });
  const { rows } = await t.owner.query("select id from media where offer_id = $1 limit 1", [offerId]);
  const photo = await one.post("/staff/orders", order("media", rows[0].id));
  await one.post(`/staff/orders/${photo.body.id}/decision`, { action: "removed", outcome: "The photo is closed" });
  expect(await there(`public/${rows[0].id}`)).toBe(false);
  expect(await there(`held/${rows[0].id}`)).toBe(true);

  const about = await one.post("/staff/orders", order("conversation", chat.body.id));
  const { items } = (await one.get("/staff/orders")).body;
  const holds = items.find((row: { id: string }) => row.id === about.body.id).holds;
  expect(holds.map((row: { accountId: string }) => row.accountId).sort()).toEqual([buyer.id, seller.id].sort());
  // A chat or an account cannot be removed here.
  const removed = await one.post(`/staff/orders/${about.body.id}/decision`, {
    action: "removed",
    outcome: "Remove it",
  });
  expect(removed.status).toBe(400);
});

test("a photo stays where it is when the order cannot be saved", async () => {
  const seller = await t.signIn("Unsaved order seller");
  const { offerId } = await make.live(seller);
  const { rows } = await t.owner.query("select id from media where offer_id = $1 limit 1", [offerId]);
  const made = await one.post("/staff/orders", order("media", rows[0].id));
  await t.owner.query(
    `create function refuse_order() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$;
     create trigger refuse_order before update on legal_order for each row execute function refuse_order()`,
  );
  const body = { action: "removed", outcome: "The photo is closed" };
  expect((await two.post(`/staff/orders/${made.body.id}/decision`, body)).status).toBe(500);
  await t.owner.query("drop trigger refuse_order on legal_order; drop function refuse_order()");
  expect(await there(`public/${rows[0].id}`)).toBe(true);
  expect((await t.owner.query("select state from media where id = $1", [rows[0].id])).rows[0].state).toBe("ready");
  expect((await two.post(`/staff/orders/${made.body.id}/decision`, body)).status).toBe(200);
  expect(await there(`held/${rows[0].id}`)).toBe(true);
});

test("an order about a staff member is hidden from them, and they cannot add to it", async () => {
  const chief = await t.signIn("Ordered chief");
  await t.makeStaff(chief.id, "reviewer");
  await t.makeStaff(chief.id, "admin");
  const { offerId } = await make.live(chief);
  const record = async (...what: Parameters<typeof order>) =>
    (await one.post("/staff/orders", order(...what))).body as { id: string; number: number };
  const own = await record("account", chief.id);
  const listing = await record("offer", offerId, { keepSafe: false });
  const other = await record("other", null);
  const held = await record("other", null);
  await one.post(`/staff/orders/${held.id}/holds`, { accountId: chief.id, reason: "Keep the records" });

  const all = [own, listing, other, held].map(({ id }) => id);
  const seen = async (who: Client) =>
    (await who.get("/staff/orders")).body.items
      .map((row: { id: string }) => row.id)
      .filter((id: string) => all.includes(id));
  expect((await seen(one)).sort()).toEqual([...all].sort());
  expect(await seen(chief)).toEqual([other.id]);

  const add = async (id: string, accountId: string) =>
    (await chief.post(`/staff/orders/${id}/holds`, { accountId, reason: "Keep these records" })).status;
  expect(await add(own.id, two.id)).toBe(403);
  expect(await add(listing.id, two.id)).toBe(403);
  expect(await add(other.id, chief.id)).toBe(403);
  expect(await add(other.id, two.id)).toBe(201);
  const opened = await chief.post("/staff/access", {
    subjectType: "document",
    subjectId: crypto.randomUUID(),
    order: own.number,
    reason: "Reading the papers of the order",
  });
  expect(opened.status).toBe(403);

  const holdsOn = async (who: Client) =>
    (await who.get(`/staff/audit?subject=${chief.id}&action=hold.`)).body.items.length;
  expect(await holdsOn(admin)).toBe(2);
  expect(await holdsOn(chief)).toBe(0);
});

test("each look at orders and incidents is recorded", async () => {
  await one.get("/staff/orders");
  await admin.get("/staff/incidents");
  const count = async (action: string, actor: string) =>
    (await admin.get(`/staff/audit?action=${action}&actor=${actor}`)).body.items.length;
  expect(await count("order.read", one.id)).toBeGreaterThan(0);
  expect(await count("incident.read", admin.id)).toBeGreaterThan(0);
});

test("only the right staff see orders and incidents", async () => {
  const support = await t.signIn("Support only");
  await t.makeStaff(support.id, "support");
  const member = await t.signIn("Nobody special");
  for (const who of [support, member]) {
    expect((await who.get("/staff/orders")).status).toBe(403);
    expect((await who.get("/staff/incidents")).status).toBe(403);
  }
  expect((await one.get("/staff/incidents")).status).toBe(403);
  expect((await one.post("/staff/orders", order("offer", crypto.randomUUID()))).status).toBe(404);
  expect((await one.post("/staff/orders", order("offer", null))).status).toBe(400);
  expect((await one.post("/staff/orders", order("other", null, { receivedAt: ago(-5) }))).status).toBe(400);
});

test("an incident has its report times and tells each person once", async () => {
  const hurt = await t.signIn("Affected person");
  const other = await t.signIn("Unaffected person");
  const made = await admin.post("/staff/incidents", {
    title: "Lost backup disk",
    whatHappened: "A disk was lost on the way to the office",
    severity: "high",
    personalData: true,
    noticedAt: ago(1),
  });
  expect(made.status).toBe(201);
  const { id, certInDue, boardDue } = made.body;
  expect((new Date(certInDue).getTime() - Date.now()) / 3_600_000).toBeCloseTo(5, 1);
  expect((new Date(boardDue).getTime() - Date.now()) / 3_600_000).toBeCloseTo(71, 1);

  const path = `/staff/incidents/${id}`;
  expect((await admin.post(`${path}/tell`)).body.code).toBe("WRONG_STEP");
  await admin.patch(path, {
    messageEn: "A disk with your details was lost. It was encrypted.",
    messageHi: "आपकी जानकारी वाली एक डिस्क खो गई। वह एन्क्रिप्टेड थी।",
  });
  expect((await admin.post(`${path}/people`, { accountIds: [hurt.id, crypto.randomUUID()] })).body).toEqual({
    added: 1,
  });
  expect((await hurt.get("/me/incidents")).body.items).toEqual([]);
  expect((await admin.post(`${path}/tell`)).status).toBe(202);
  await clock.tellIncidentPeople(make.worker);
  await clock.tellIncidentPeople(make.worker);

  const { items } = (await hurt.get("/me/incidents")).body;
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ messageEn: "A disk with your details was lost. It was encrypted." });
  expect(items[0]).not.toHaveProperty("whatHappened");
  expect((await other.get("/me/incidents")).body.items).toEqual([]);
  const notices = await noticesOf(hurt.id, "data_incident");
  expect(new Set(notices.map((row) => row.channel)).size).toBe(notices.length);

  // The words people read stay, and the case closes only after both duties.
  expect((await admin.patch(path, { messageEn: "Something completely different now." })).body.code).toBe("WRONG_STEP");
  const lessons = { lessons: "Disks now travel with two people and a seal." };
  expect((await admin.post(`${path}/close`, lessons)).status).toBe(400);
  await admin.patch(path, { boardReportAt: ago(0), boardReference: "DPB-1" });
  expect((await admin.post(`${path}/close`, lessons)).status).toBe(200);
});

test("people of an incident can be chosen by when they were signed in", async () => {
  const person = await t.signIn("Signed in that day");
  await t.owner.query(
    "update session set created_at = '2020-01-05', expires_at = '2020-02-04', revoked_at = '2020-01-06' where account_id = $1",
    [person.id],
  );
  const made = await admin.post("/staff/incidents", {
    title: "Old breach found",
    whatHappened: "Found in an old log",
    severity: "low",
    personalData: true,
    noticedAt: ago(1),
  });
  const people = (from: string, to: string) => admin.post(`/staff/incidents/${made.body.id}/people`, { from, to });
  expect((await people("2020-01-07T00:00:00Z", "2020-01-08T00:00:00Z")).body.added).toBe(0);
  expect((await people("2020-01-05T12:00:00Z", "2020-01-05T13:00:00Z")).body.added).toBe(1);
  expect((await people("2020-01-05T13:00:00Z", "2020-01-05T12:00:00Z")).status).toBe(400);
});

test("administrators hear once before each deadline, and the person on call at most once an hour", async () => {
  const near = await one.post("/staff/orders", order("other", null, { receivedAt: ago(2.8) }));
  const calm = await one.post("/staff/orders", order("other", null, { receivedAt: ago(0.1) }));
  await clock.raiseDuties(make.worker);
  await clock.raiseDuties(make.worker);
  const keys = (await noticesOf(admin.id, "duty_near")).map((row) => row.dedupe_key);
  expect(keys).toContain(`order:${near.body.id}`);
  expect(keys).not.toContain(`order:${calm.body.id}`);

  const sent: string[] = [];
  const send = async (_to: string, text: string) => void sent.push(text);
  await t.owner.query("delete from system_run where name = 'alert'");
  await clock.warnOnCall(make.worker, send, "a@b.in");
  await clock.warnOnCall(make.worker, send, "a@b.in");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatch(/\d+ orders are near or past their time/);
  await clock.warnOnCall(make.worker, send, undefined);
  expect(sent).toHaveLength(1);
});

test("nobody whom an order concerns ends a hold of it", async () => {
  const concerned = await make.staffMember("reviewer", "Concerned reviewer");
  const helper = await t.signIn("Helper of the concerned");
  const made = await one.post("/staff/orders", order("account", concerned.id));
  const holds = `/staff/orders/${made.body.id}/holds`;
  await one.post(holds, { accountId: helper.id, reason: "Named in the order too" });
  for (const id of [concerned.id, helper.id]) {
    expect((await concerned.delete(`${holds}/${id}`)).body.code).toBe("NOT_ALLOWED");
  }
  // Held, though the order is about somebody else.
  const about = await one.post("/staff/orders", order("account", helper.id));
  await one.post(`/staff/orders/${about.body.id}/holds`, { accountId: concerned.id, reason: "Helped with it" });
  const own = await concerned.delete(`/staff/orders/${about.body.id}/holds/${concerned.id}`);
  expect(own.body.code).toBe("NOT_ALLOWED");
  expect((await two.delete(`${holds}/${concerned.id}`)).status).toBe(204);
});

test("security events are read page by page to the first, without a gap or a repeat", async () => {
  const admin = await t.signIn("Reads long logs");
  await t.makeStaff(admin.id, "admin");
  const person = await t.signIn("Attacked");
  // Many share one moment, so the time alone would not tell where a page ended.
  await t.owner.query(
    `insert into security_event (kind, account_id, details, recorded_at)
     select 'code_wrong', $1, jsonb_build_object('n', n), now() - make_interval(hours => 1 + n / 150) from generate_series(1, 450) as n`,
    [person.id],
  );
  const read = (before?: string) =>
    admin.post("/staff/security-events", {
      accountId: person.id,
      reason: "When did it begin",
      ...(before && { before }),
    });
  const seen: string[] = [];
  const sizes: number[] = [];
  let next: string | null = "";
  while (next !== null) {
    const { status, body }: { status: number; body: { items: { id: string }[]; next: string | null } } =
      await read(next);
    expect(status).toBe(200);
    seen.push(...body.items.map((item) => item.id));
    sizes.push(body.items.length);
    next = body.next;
  }
  const { rows } = await t.owner.query(
    "select id::text from security_event where account_id = $1 order by recorded_at desc, id desc",
    [person.id],
  );
  expect(seen).toEqual(rows.map((row) => row.id));
  expect(sizes).toEqual([200, 200, rows.length - 400]);
  expect((await read("yesterday")).status).toBe(400);
});
