import { afterAll, beforeAll, expect, test } from "vitest";
import { endOwnerRequests } from "../../src/clock/owner-requests.ts";
import { connect, type Db } from "../../src/db.ts";
import { env } from "../../src/env.ts";
import { lastText } from "../../src/sms.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
let propertyId: string;
let db: Db;
beforeAll(async () => {
  db = connect(env.WORKER_DATABASE_URL, 2);
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId, propertyId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await db.destroy();
  await t.stop();
});

test("a broker needs a registration and an owner's consent, and the owner can withdraw it", async () => {
  const owner = await t.signIn("Real Owner");
  const { propertyId } = await make.live(owner);
  const broker = await t.signIn("Broker");
  const made = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    propertyId,
    terms: make.SALE,
  });
  await make.verify(broker);
  for (let i = 0; i < 3; i++) await make.photo(broker, made.body.id);
  const own = await broker.post(`/offers/${made.body.id}/authority`, {
    kind: "owner_consent",
    ownerContact: broker.phone,
  });
  expect(own.status).toBe(400);
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  await broker.post(`/offers/${made.body.id}/submit`);

  const asked = (await owner.get("/me/consent-requests")).body.items;
  expect(asked).toHaveLength(1);
  expect((await broker.get("/me/consent-requests")).body.items).toHaveLength(0);
  expect((await owner.post(`/me/consent-requests/${asked[0].id}`, { allow: true })).body.ownershipChecked).toBe(true);
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("checking");
  await make.verify(broker, "rera_agent");
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.sellers.map((seller: { role: string }) => seller.role).sort()).toEqual(["broker", "owner"]);

  expect(
    (await t.signIn("Stranger").then((x) => x.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)))
      .status,
  ).toBe(404);
  expect((await owner.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)).status).toBe(204);
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
});

test("a broker's friend cannot stand in for the owner", async () => {
  const broker = await t.signIn("Sly broker");
  const friend = await t.signIn("Friend");
  const made = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: friend.phone });
  const [asked] = (await friend.get("/me/consent-requests")).body.items;
  const reply = await friend.post(`/me/consent-requests/${asked.id}`, { allow: true });
  expect(reply.body).toEqual({ allowed: true, ownershipChecked: false });
  expect((await broker.get(`/offers/${made.body.id}`)).body.authority[0]).toMatchObject({
    result: "pending",
    note: "owner_agreed",
  });
});

const sql = (text: string, values: unknown[] = []) => t.owner.query(text, values);

/** A broker's draft offer on a home of its own. */
async function asking(broker: Client, propertyId?: string) {
  const made = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    ...(propertyId ? { propertyId } : { property: await make.home() }),
    terms: make.SALE,
  });
  return made.body as { id: string; propertyId: string };
}
const ask = (broker: Client, offer: { id: string }, ownerContact: string) =>
  broker.post(`/offers/${offer.id}/authority`, { kind: "owner_consent", ownerContact });

test("an owner's own no is told apart from that of a check", async () => {
  const [broker, owner] = [await t.signIn("Asks twice"), await t.signIn("Answers twice")];
  for (const allow of [false, true]) {
    await ask(broker, await asking(broker), owner.phone);
    const { items } = (await owner.get("/me/consent-requests")).body;
    const open = items.find((item: { result: string }) => item.result === "pending");
    await owner.post(`/me/consent-requests/${open.id}`, { allow });
  }
  await sql("update authority set result = 'failed', note = 'name_differs' where granted_by = $1 and note = $2", [
    owner.id,
    "owner_agreed",
  ]);
  const { items } = (await owner.get("/me/consent-requests")).body;
  expect(items.map((item: { result: string; refused: boolean }) => [item.result, item.refused])).toEqual([
    ["failed", false],
    ["failed", true],
  ]);
});
const authorityCheck = async (broker: Client, offerId: string) =>
  (await broker.get(`/offers/${offerId}`)).body.checks.find((check: { kind: string }) => check.kind === "authority");

test("each role sends only its own papers", async () => {
  const kinds = ["title", "power_of_attorney", "rera_project", "owner_consent"];
  const cases: [role: string, type: string, allowed: string[]][] = [
    ["owner", "home", ["title"]],
    ["representative", "home", ["title", "power_of_attorney"]],
    ["broker", "home", ["owner_consent"]],
    ["builder", "home", ["title"]],
    ["builder", "project", ["rera_project"]],
  ];
  for (const [role, type, allowed] of cases) {
    const who = await t.signIn(`A ${role}`);
    const made = await who.post("/offers", {
      publicPlace: "1",
      intent: "sale",
      sellerRole: role,
      property: await make.home(),
      terms: make.SALE,
    });
    if (type === "project") {
      await sql(`update property set type = 'project', details = details || $2 where id = $1`, [
        made.body.propertyId,
        JSON.stringify({ identity: { reraNumber: "TEST-0001" } }),
      ]);
    }
    const documentId = await make.document(who);
    for (const kind of kinds) {
      const body =
        kind === "owner_consent" ? { kind, ownerContact: (await t.signIn("Asked")).phone } : { kind, documentId };
      const reply = await who.post(`/offers/${made.body.id}/authority`, body);
      expect([role, type, kind, reply.status]).toEqual([role, type, kind, allowed.includes(kind) ? 201 : 422]);
      if (reply.status === 422) expect(reply.body.code).toBe("PAPER_KIND");
    }
  }
});

test("a project paper needs a registration number in the format of the state", async () => {
  const builder = await t.signIn("Builder");
  const made = await builder.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "builder",
    property: await make.home(),
    terms: make.SALE,
  });
  await sql("update property set type = 'project' where id = $1", [made.body.propertyId]);
  const documentId = await make.document(builder, "rera_certificate");
  const send = (reference?: string) =>
    builder.post(`/offers/${made.body.id}/authority`, { kind: "rera_project", documentId, reference });
  expect((await send()).body.problems.reference.code).toBe("needed");
  const rules = await sql("select id, rules from state_rule_set");
  try {
    await sql(
      `update state_rule_set set rules = rules || '{"registrationFormat": {"agent": null, "project": "^P-[0-9]+$"}}'`,
    );
    expect((await send("12345")).body.problems.reference.code).toBe("registration_format");
    expect((await send("P-12345")).status).toBe(201);
    expect((await send("P-999")).body.problems.reference.code).toBe("not_the_same");
  } finally {
    for (const row of rules.rows) await sql("update state_rule_set set rules = $2 where id = $1", [row.id, row.rules]);
  }
  const saved = await sql("select details -> 'identity' ->> 'reraNumber' as number from property where id = $1", [
    made.body.propertyId,
  ]);
  expect(saved.rows[0].number).toBe("P-12345");
});

test("one request for each owner and property, and three a day for each number", async () => {
  const broker = await t.signIn("Eager 99999 broker.example");
  const owner = await t.signIn("Asked Owner");
  const first = await asking(broker);
  const sent = await ask(broker, first, owner.phone);
  expect(sent.body.ownerTold).toBe(true);
  const text = lastText(owner.phone)!;
  expect(text).toContain("Eager  brokerexample, a broker,");
  expect(text).toContain("Shankar Nagar");
  expect(text).not.toContain("99999");
  const asked = await sql("select asked_at, ends_at - created_at as lasts from authority where id = $1", [
    sent.body.id,
  ]);
  expect(asked.rows[0].asked_at).not.toBeNull();
  expect(asked.rows[0].lasts).toMatchObject({ days: 30 });
  expect((await ask(broker, first, owner.phone)).body.code).toBe("WRONG_STEP");

  await sql("update account set language = 'hi', notice_language = null where id = $1", [owner.id]);
  expect((await ask(broker, await asking(broker), owner.phone)).status).toBe(201);
  expect(lastText(owner.phone)).toContain("शंकर नगर");
  expect((await ask(broker, await asking(broker), owner.phone)).status).toBe(201);
  const other = await t.signIn("Fourth broker");
  const fourth = await asking(other);
  const refused = await ask(other, fourth, owner.phone);
  expect(refused.status).toBe(429);
  expect((await other.get(`/offers/${fourth.id}`)).body.authority).toHaveLength(0);
});

test("a request that is repeated with its key does not reach the owner twice", async () => {
  const broker = await t.signIn("Repeating broker");
  const owner = await t.signIn("Owner asked once");
  const offer = await asking(broker);
  const send = () =>
    broker.post(
      `/offers/${offer.id}/authority`,
      { kind: "owner_consent", ownerContact: owner.phone },
      { "idempotency-key": "0198c0de-0000-7000-8000-000000000001" },
    );
  const first = await send();
  await sql("update authority set asked_at = now() - interval '1 hour' where id = $1", [first.body.id]);
  expect((await send()).body).toEqual(first.body);
  const { rows } = await sql("select asked_at < now() - interval '30 minutes' as once from authority where id = $1", [
    first.body.id,
  ]);
  expect(rows[0].once).toBe(true);
});

test("an owner who said yes gives a title paper that the broker cannot open", async () => {
  const broker = await t.signIn("Broker with a paper");
  const owner = await t.signIn("Owner with a paper");
  const offer = await asking(broker);
  await make.verify(broker);
  for (let i = 0; i < 3; i++) await make.photo(broker, offer.id);
  const consent = (await ask(broker, offer, owner.phone)).body;
  expect((await broker.post(`/offers/${offer.id}/submit`)).status).toBe(200);
  const documentId = await make.document(owner);
  const give = (who: Client) => who.post(`/me/consent-requests/${consent.id}/title`, { documentId });
  expect((await give(owner)).status).toBe(404);
  await owner.post(`/me/consent-requests/${consent.id}`, { allow: true });
  expect((await give(broker)).status).toBe(404);

  const [reviewer] = await make.reviewers();
  const early = await reviewer.post(`/staff/authority/${consent.id}/decision`, {
    result: "passed",
    reason: "Too early",
  });
  expect(early.body.code).toBe("WRONG_STEP");
  const title = await give(owner);
  expect(title.status).toBe(201);
  expect((await give(owner)).body.id).toBe(title.body.id);
  expect((await broker.get(`/documents/${documentId}/link`)).status).toBe(404);
  await make.decidePaper(title.body.id);
  expect((await authorityCheck(broker, offer.id)).result).not.toBe("passed");
  await make.decidePaper(consent.id);
  expect((await authorityCheck(broker, offer.id)).result).toBe("passed");
  const [mine] = (await owner.get("/me/consent-requests")).body.items;
  expect(mine.title).toMatchObject({ result: "passed" });

  expect((await owner.delete(`/properties/${offer.propertyId}/broker-consents/${offer.id}`)).status).toBe(204);
  expect((await authorityCheck(broker, offer.id)).result).not.toBe("passed");
});

test("the proven owner takes any broker down, and somebody else only withdraws their own yes", async () => {
  const owner = await t.signIn("First co-owner");
  const { propertyId } = await make.live(owner);
  const broker = await t.signIn("Broker of the second");
  const second = await t.signIn("Second co-owner");
  const offer = await asking(broker, propertyId);
  const consent = (await ask(broker, offer, second.phone)).body;
  await second.post(`/me/consent-requests/${consent.id}`, { allow: true });
  const url = `/properties/${propertyId}/broker-consents/${offer.id}`;
  expect((await broker.delete(url)).status).toBe(404);
  expect((await second.delete(url)).status).toBe(204);
  expect((await owner.delete(url)).status).toBe(404);
  const next = (await ask(broker, offer, owner.phone)).body;
  await owner.post(`/me/consent-requests/${next.id}`, { allow: true });
  expect((await second.delete(url)).status).toBe(404);
  expect((await owner.delete(url)).status).toBe(204);
});

test("a request ends after 30 days, and no row then needs its hash", async () => {
  const broker = await t.signIn("Slow broker");
  const owner = await t.signIn("Silent owner");
  const offer = await asking(broker);
  const consent = (await ask(broker, offer, owner.phone)).body;
  await sql("update authority set ends_at = now() - interval '1 minute' where id = $1", [consent.id]);
  expect((await owner.get("/me/consent-requests")).body.items).toHaveLength(0);
  expect((await owner.post(`/me/consent-requests/${consent.id}`, { allow: true })).status).toBe(404);

  await endOwnerRequests(db);
  const { rows } = await sql("select result, note, owner_contact_hash from authority where id = $1", [consent.id]);
  expect(rows[0]).toEqual({ result: "expired", note: "request_ended", owner_contact_hash: null });
  const told = await sql("select 1 from notification where account_id = $1 and template = 'owner_request_ended'", [
    broker.id,
  ]);
  expect(told.rowCount).toBeGreaterThan(0);
  expect((await ask(broker, offer, owner.phone)).status).toBe(201);
});

test("checklist papers are reviewed, and buyers see only their state", async () => {
  const [reviewer] = await make.reviewers();
  const documentId = await make.document(seller, "checklist");
  expect((await seller.post(`/offers/${offerId}/papers`, { kind: "no_such", documentId })).status).toBe(404);
  const paper = await seller.post(`/offers/${offerId}/papers`, { kind: "tax_receipt", documentId });
  expect(paper.status).toBe(201);
  const shown = async () =>
    (await t.client().get(`/properties/${propertyId}`)).body.sellers.find(
      (row: { offerId: string }) => row.offerId === offerId,
    ).papers;
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "pending" }]);
  const decision = { result: "passed", reason: "Receipt for this year" };
  expect((await seller.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(403);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(200);
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "passed" }]);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  const own = await seller.get(`/offers/${offerId}`);
  expect(own.body.checklist.find((row: { kind: string }) => row.kind === "tax_receipt").result).toBe("passed");
});

/** A project whose builder gave a reason for having no number. */
async function project(who: Client, propertyId?: string) {
  const name = `Court ${crypto.randomUUID().slice(0, 8)}`;
  const made = await who.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "builder",
    ...(propertyId
      ? { propertyId }
      : {
          property: {
            ...(await make.home()),
            type: "project",
            projectName: name,
            bedrooms: undefined,
            details: { noReraReason: "Fewer than eight flats on a small plot" },
            identity: {},
          },
        }),
    terms: make.SALE,
  });
  expect(made.status).toBe(201);
  await make.verify(who);
  await make.verify(who, "business");
  for (let i = 0; i < 3; i++) await make.photo(who, made.body.id);
  return made.body as { id: string; propertyId: string };
}
async function projectPaper(who: Client, id: string, reference?: string) {
  const documentId = await make.document(who, "rera_certificate");
  const sent = await who.post(`/offers/${id}/authority`, { kind: "rera_project", documentId, reference });
  expect(sent.status).toBe(201);
  return sent.body.id as string;
}
const numberOf = async (id: string) =>
  (
    await sql(
      `select details #>> '{identity,reraNumber}' as number,
         (select key from property_identity where property_id = property.id and kind = 'rera_project') as key
       from property where id = $1`,
      [id],
    )
  ).rows[0];

test("another builder's number reaches a public project only when a reviewer passes the paper", async () => {
  const [builder, other] = [await t.signIn("First builder"), await t.signIn("Other builder")];
  const first = await project(builder);
  await make.verify(builder, "rera_project", "CG/2026/00111");
  const paper = await projectPaper(builder, first.id);
  expect((await builder.post(`/offers/${first.id}/submit`)).status).toBe(200);
  await make.decidePaper(paper);
  expect((await make.decideCheck(first.id, "rera")).body.status).toBe("live");

  const second = await project(other, first.propertyId);
  const sent = await projectPaper(other, second.id, "CG-2026/00777");
  expect(await numberOf(first.propertyId)).toEqual({ number: null, key: null });
  expect(await make.evaluate(first.id)).toBe("live");
  const [reviewer] = await make.reviewers();
  await other.post(`/offers/${second.id}/submit`);
  const { items } = (await reviewer.get("/staff/queues/authority")).body;
  expect(items.find((item: { id: string }) => item.id === sent).reference).toBe("CG-2026/00777");

  await make.decidePaper(sent);
  expect(await numberOf(first.propertyId)).toEqual({ number: "CG-2026/00777", key: "rera_project|CG|CG202600777" });
});

test("a number sent with the paper stays when the builder is approved, and finds the project again", async () => {
  const builder = await t.signIn("Number with the paper");
  const made = await project(builder);
  await make.verify(builder, "rera_project", "CG/2026/00888");
  const paper = await projectPaper(builder, made.id, "CG/2026/00888");
  const expected = { number: "CG/2026/00888", key: "rera_project|CG|CG202600888" };
  expect(await numberOf(made.propertyId)).toEqual(expected);
  await builder.post(`/offers/${made.id}/submit`);
  await make.decidePaper(paper);
  expect(await make.statusOf(made.id)).toBe("live");
  expect(await numberOf(made.propertyId)).toEqual(expected);

  const twin = await t.signIn("Lists it once more");
  const match = await twin.post("/properties/match", {
    ...(await make.home()),
    type: "project",
    projectName: "Another name",
    bedrooms: undefined,
    details: {},
    identity: { reraNumber: "cg 2026 00888" },
  });
  expect(match.body).toMatchObject({ result: "same", property: { id: made.propertyId } });
});
