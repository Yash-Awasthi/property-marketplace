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

test("a letter stands for an owner without a phone, for its price and only while no owner has an account", async () => {
  const broker = await t.signIn("Letter Broker");
  const made = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  const id = made.body.id;
  await make.verify(broker);
  await make.verify(broker, "rera_agent");
  for (let i = 0; i < 3; i++) await make.photo(broker, id);
  const send = async () =>
    broker.post(`/offers/${id}/authority`, {
      kind: "signed_consent",
      documentId: await make.document(broker, "signed_consent"),
    });
  const letter = (await send()).body.id;
  await broker.post(`/offers/${id}/submit`);
  const [reviewer] = await make.reviewers();
  const decide = async (authorityId: string, more: object) => {
    const { documentId } = (await reviewer!.get(`/staff/authority/${authorityId}`)).body;
    const body = { result: "passed", reason: "Names and address match", documentId, ...more };
    return reviewer!.post(`/staff/authority/${authorityId}/decision`, body);
  };
  expect((await decide(letter, {})).body.problems.expiresOn.code).toBe("needed");
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  expect((await decide(letter, { expiresOn: day(900) })).body).toMatchObject({ result: "passed", status: "live" });
  const [row] = (await broker.get(`/offers/${id}`)).body.authority;
  expect(Date.parse(row.expiresAt)).toBeLessThan(Date.now() + 200 * 86_400_000);
  const price = make.SALE.pricePaise;
  const change = async (pricePaise: number) => {
    const { version } = (await broker.get(`/offers/${id}`)).body;
    return broker.patch(`/offers/${id}`, { pricePaise }, { "if-match": `"${version}"` });
  };
  expect((await change(price * 2)).body).toMatchObject({ problems: { pricePaise: { code: "outside_signed" } } });
  expect((await change(Math.round(price * 1.05))).status).toBe(200);

  const owner = await t.signIn("Owner with an account");
  const { propertyId } = await make.live(owner);
  const other = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    propertyId,
    terms: make.SALE,
  });
  const second = await broker.post(`/offers/${other.body.id}/authority`, {
    kind: "signed_consent",
    documentId: await make.document(broker, "signed_consent"),
  });
  expect((await decide(second.body.id, { expiresOn: day(90) })).body.code).toBe("WRONG_STEP");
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
  // The rules of the state can free a kind of property from the registration.
  const free = (types: string[]) =>
    t.owner.query("update state_rule_set set rules = rules || jsonb_build_object('brokerWithoutRera', $1::jsonb)", [
      JSON.stringify(types),
    ]);
  const { type } = (await t.client().get(`/properties/${propertyId}`)).body;
  for (const [types, status] of [
    [[type], "live"],
    [["farmland"], "checking"],
  ] as const) {
    await free([...types]);
    await make.evaluate(made.body.id);
    expect(await make.statusOf(made.body.id)).toBe(status);
  }
  await free([]);
  await make.verify(broker, "rera_agent");
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  // The broker has one check more, and the proven owner is still above.
  expect(page.sellers.map((seller: { role: string; proven: boolean }) => [seller.role, seller.proven])).toEqual([
    ["owner", true],
    ["broker", false],
  ]);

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

test("a yes covers a range of prices and six months, and another price waits for the owner", async () => {
  const [owner, broker] = [await t.signIn("Owner with limits"), await t.signIn("Broker with limits")];
  const { propertyId } = await make.live(owner);
  const offer = await asking(broker, propertyId);
  const consent = (await ask(broker, offer, owner.phone)).body;
  const say = (body: object) => owner.post(`/me/consent-requests/${consent.id}`, { allow: true, ...body });
  expect((await say({ lowestPaise: 46_00_000_00 })).body.problems.lowestPaise.code).toBe("range_without_price");
  expect((await say({ highestPaise: 44_00_000_00 })).body.problems.highestPaise.code).toBe("range_without_price");
  expect((await say({ lowestPaise: 44_00_000_00, highestPaise: 50_00_000_00 })).status).toBe(200);
  const lasts = await sql("select expires_at - now() > interval '182 days' as long from authority where id = $1", [
    consent.id,
  ]);
  expect(lasts.rows[0].long).toBe(true);

  const change = async (pricePaise: number) =>
    (await broker.patch(`/offers/${offer.id}`, { pricePaise }, await make.version(offer.id))).body;
  expect((await change(50_00_000_00)).pricePaise).toBe(50_00_000_00);
  const waits = await change(60_00_000_00);
  expect(waits.pricePaise).toBe(50_00_000_00);
  expect(waits.authority[0].askedPricePaise).toBe(60_00_000_00);
  // The form sends the shown price again with every other term.
  expect((await change(50_00_000_00)).authority[0].askedPricePaise).toBe(60_00_000_00);

  const answer = (who: Client, allow: boolean, pricePaise: number) =>
    who.post(`/me/consent-requests/${consent.id}/price`, { allow, pricePaise });
  expect((await answer(broker, true, 60_00_000_00)).status).toBe(404);
  expect((await answer(owner, true, 55_00_000_00)).body.code).toBe("CHANGED");
  expect((await answer(owner, false, 60_00_000_00)).body).toEqual({ allowed: false });
  expect((await broker.get(`/offers/${offer.id}`)).body.pricePaise).toBe(50_00_000_00);
  await change(60_00_000_00);
  expect((await answer(owner, true, 60_00_000_00)).body).toEqual({ allowed: true });
  expect((await broker.get(`/offers/${offer.id}`)).body).toMatchObject({
    pricePaise: 60_00_000_00,
    authority: [{ askedPricePaise: null, priceLowPaise: 54_00_000_00, priceHighPaise: 66_00_000_00 }],
  });
  expect((await change(65_00_000_00)).pricePaise).toBe(65_00_000_00);

  // The yes can be asked for again in its last month only.
  await sql("update authority set ends_at = now() where id = $1", [consent.id]);
  expect((await ask(broker, offer, owner.phone)).body.code).toBe("WRONG_STEP");
  await sql("update authority set expires_at = now() + interval '20 days' where id = $1", [consent.id]);
  expect((await ask(broker, offer, owner.phone)).status).toBe(201);
});

/** A person whose claim on a property has passed. */
async function claims(name: string, propertyId: string, joint = false) {
  const owner = await t.signIn(name);
  await make.verify(owner);
  const { id } = (await owner.post(`/properties/${propertyId}/claim`)).body;
  const paper = await make.paper(owner, id);
  const [reviewer] = await make.reviewers();
  const { items } = (await reviewer.get("/staff/queues/authority?limit=200")).body;
  expect(items.some((item: { id: string }) => item.id === paper.id)).toBe(true);
  const decision = { result: "passed", reason: "Deed read", joint };
  expect((await reviewer.post(`/staff/authority/${paper.id}/decision`, decision)).status).toBe(200);
  return { owner, id };
}
const others = async (who: Client, propertyId: string) =>
  (await who.get(`/properties/${propertyId}/other-offers`)).body as { proven: boolean; items: { id: string }[] };

test("an owner who lists nothing proves the property, and takes others down by their role", async () => {
  const broker = await t.signIn("Broker of a silent owner");
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  const agent = await t.signIn("Agent with a power");
  const second = await make.live(agent, { role: "representative", propertyId });
  const builder = await t.signIn("Builder with a contract");
  const third = await make.live(builder, { role: "builder", propertyId });
  // The owner behind the broker of this test would be a rival.
  await sql("update authority set revoked_at = now() where offer_id = $1 and kind = 'title'", [offerId]);

  const stranger = await t.signIn("Says it is theirs");
  const empty = (await stranger.post(`/properties/${propertyId}/claim`)).body;
  expect((await stranger.post(`/properties/${propertyId}/claim`)).body).toMatchObject({
    code: "ALREADY_LISTED",
    offerId: empty.id,
  });
  expect(await others(stranger, propertyId)).toEqual({ proven: false, items: [] });
  expect((await stranger.post(`/offers/${empty.id}/submit`)).body.code).toBe("WRONG_STEP");
  expect((await stranger.post(`/offers/${empty.id}/close`, { reason: "sold" })).body.code).toBe("WRONG_STEP");

  const { owner, id } = await claims("Silent owner", propertyId);
  expect(await make.statusOf(id)).toBe("draft");
  const takeDown = (who: Client, offer: string) =>
    who.post(`/properties/${propertyId}/other-offers/${offer}/take-down`);
  expect((await others(owner, propertyId)).items).toHaveLength(3);
  expect((await takeDown(stranger, second.offerId)).status).toBe(404);
  expect((await takeDown(owner, third.offerId)).body).toEqual({ result: "asked" });
  expect(await make.statusOf(third.offerId)).toBe("live");
  expect((await takeDown(owner, second.offerId)).body).toEqual({ result: "hidden" });
  expect((await agent.get(`/offers/${second.offerId}`)).body).toMatchObject({
    status: "paused",
    closedReason: "staff:owner_objects",
  });
  expect((await agent.post(`/offers/${second.offerId}/confirm-availability`)).body.code).toBe("WRONG_STEP");
  const asked = await sql("select count(*)::int as cases from complaint where raised_by = $1", [owner.id]);
  expect(asked.rows[0].cases).toBe(2);
  expect((await takeDown(owner, offerId)).body).toEqual({ result: "taken_down" });
  expect(await make.statusOf(offerId)).toBe("checking");

  expect((await owner.post(`/offers/${id}/close`, { reason: "sold" })).body.closed).toContain(id);
  expect(await make.statusOf(third.offerId)).toBe("closed");
});

test("the title of another gives no rights before the person is checked, also when the claim becomes a draft", async () => {
  const broker = await t.signIn("Broker with a letter");
  const { offerId, propertyId } = await make.live(broker, { role: "broker" });
  await sql("update authority set revoked_at = now() where offer_id = $1", [offerId]);
  await sql(
    "insert into authority (offer_id, kind, document_id, result, price_low_paise, price_high_paise, expires_at) values ($1, 'signed_consent', $2, 'passed', 1, 1000000000000, now() + interval '90 days')",
    [offerId, await make.document(broker, "signed_consent")],
  );
  expect(await make.evaluate(offerId)).toBe("live");
  const thief = await t.signIn("Has a copy of the deed");
  const { id } = (await thief.post(`/properties/${propertyId}/claim`)).body;
  const paper = await make.paper(thief, id);
  const [reviewer] = await make.reviewers();
  await reviewer.get("/staff/queues/authority?limit=200");
  await reviewer.post(`/staff/authority/${paper.id}/decision`, { result: "passed", reason: "Deed read" });
  await thief.post(`/offers/${id}/list`);
  const takeDown = () => thief.post(`/properties/${propertyId}/other-offers/${offerId}/take-down`);
  expect((await others(thief, propertyId)).proven).toBe(false);
  expect((await takeDown()).status).toBe(404);
  // With both proofs a yes on paper ends as one that was given here.
  await make.verify(thief);
  expect((await takeDown()).body).toEqual({ result: "taken_down" });
  expect(await make.statusOf(offerId)).toBe("checking");
});

test("two claims that do not fit together freeze the property, and one paper with both names does not", async () => {
  const frozen = async (id: string) =>
    (await sql("select status::text from property where id = $1", [id])).rows[0].status === "frozen";
  for (const joint of [true, false]) {
    const seller = await t.signIn("Agent of two owners");
    const { propertyId } = await make.live(seller, { role: "representative" });
    await claims("First claim", propertyId, joint);
    const { owner, id } = await claims("Second claim", propertyId, joint);
    expect(await frozen(propertyId)).toBe(!joint);
    // Listing it is one step from here, with the paper that was read.
    if (joint) {
      expect((await owner.post(`/offers/${id}/list`)).status).toBe(200);
      expect((await owner.get(`/offers/${id}`)).body).toMatchObject({ claim: false, status: "draft" });
      expect((await owner.post(`/offers/${id}/list`)).body.code).toBe("WRONG_STEP");
    }
  }
});

test("only a broker asks for brokerage, and must say how much before the offer is sent in", async () => {
  const [owner, broker] = [await t.signIn("Asks for brokerage"), await t.signIn("States no brokerage")];
  const listing = async (sellerRole: string, brokeragePaise?: number) => ({
    publicPlace: "1",
    intent: "sale",
    sellerRole,
    property: await make.home(),
    terms: { ...make.SALE, brokeragePaise },
  });
  const refused = await owner.post("/offers", await listing("owner", 100));
  expect(refused.body.problems["terms.brokeragePaise"].code).toBe("only_brokers");
  const own = (await owner.post("/offers", await listing("owner"))).body;
  expect((await owner.get(`/offers/${own.id}`)).body.brokeragePaise).toBe(0);
  const edit = await owner.patch(`/offers/${own.id}`, { brokeragePaise: 100 }, await make.version(own.id));
  expect(edit.body.problems.brokeragePaise.code).toBe("only_brokers");

  const made = (await broker.post("/offers", await listing("broker"))).body;
  expect((await broker.get(`/offers/${made.id}`)).body.missing).toContain("brokerage");
  await broker.patch(`/offers/${made.id}`, { brokeragePaise: 45_000_00 }, await make.version(made.id));
  expect((await broker.get(`/offers/${made.id}`)).body.missing).not.toContain("brokerage");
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
    terms: { ...make.SALE, ownership: undefined },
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
