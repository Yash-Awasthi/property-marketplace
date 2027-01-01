import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "../help.ts";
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

const checkOf = (body: { checks: { kind: string; result: string; reason: string }[] }, kind: string) =>
  body.checks.find((check) => check.kind === kind)!;

test("a likely match asks first, then waits for a reviewer and can be merged and separated", async () => {
  const [one, two] = await make.reviewers();
  const at = await make.spot();
  const first = await t.signIn("Near A");
  const second = await t.signIn("Near B");
  const live = await make.live(first, { property: await make.home(at) });

  const property = await make.home({
    ...at,
    latitude: at.latitude + 0.0001,
    identity: { municipalNumber: "RMC-44120" },
  });
  const asked = await second.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property });
  expect(asked).toMatchObject({ status: 409, body: { code: "POSSIBLE_MATCH" } });
  expect(asked.body.candidates[0].id).toBe(live.propertyId);

  const made = await second.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    // Not a second owner: two proven owners would freeze the joined property.
    sellerRole: "representative",
    property,
    different: true,
    terms: make.SALE,
  });
  await make.verify(second);
  for (let i = 0; i < 3; i++) await make.photo(second, made.body.id);
  const paper = await second.post(`/offers/${made.body.id}/authority`, {
    kind: "title",
    documentId: await make.document(second),
  });
  const power = await make.paper(second, made.body.id, "power_of_attorney");
  await second.post(`/offers/${made.body.id}/submit`);
  await one.post(`/staff/authority/${paper.body.id}/decision`, { result: "passed", reason: "Papers fine" });
  await make.decidePaper(power.id);
  const waiting = (await second.get(`/offers/${made.body.id}`)).body;
  expect(waiting.status).toBe("checking");
  expect(checkOf(waiting, "duplicate").result).toBe("pending");

  const buyer = await t.signIn("Saver");
  await t.owner.query("insert into saved_property values ($1, $2)", [buyer.id, made.body.propertyId]);

  const queue = (await one.get("/staff/queues/matches")).body.items;
  const match = queue.find((item: { propertyId: string }) => item.propertyId === made.body.propertyId);
  expect(match.candidate.id).toBe(live.propertyId);
  const asks = await one.post(`/staff/matches/${match.id}/decision`, { same: true, reason: "Same gate and well" });
  expect((await one.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" })).body.code).toBe(
    "SECOND_PERSON",
  );
  const merged = await two.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" });
  expect(merged.status).toBe(200);

  const moved = await t.client().get(`/properties/${made.body.propertyId}`);
  expect(moved.body).toEqual({ movedTo: live.propertyId });
  expect((await t.client().get(`/properties/${live.propertyId}`)).body.sellers).toHaveLength(2);
  const saves = await t.owner.query("select property_id from saved_property where account_id = $1", [buyer.id]);
  expect(saves.rows[0].property_id).toBe(live.propertyId);

  const undo = await one.post(`/staff/merges/${merged.body.mergeId}/undo`, { reason: "They are two houses" });
  await two.post(`/staff/approvals/${undo.body.id}`, { decision: "approved" });
  expect((await t.client().get(`/properties/${live.propertyId}`)).body.sellers).toHaveLength(1);
  const back = await t.owner.query("select property_id from saved_property where account_id = $1", [buyer.id]);
  expect(back.rows[0].property_id).toBe(made.body.propertyId);
});

test("a seller who joined the wrong property gets their own, and both are live again", async () => {
  const [one, two] = await make.reviewers();
  const home = await make.home();
  const right = await t.signIn("Right home");
  const first = await make.live(right, { property: home });
  // A second owner with proof: the joined property is frozen until the two are told apart.
  const second = await t.signIn("Wrong home");
  const joined = await make.live(second, { property: home });
  expect(joined.propertyId).toBe(first.propertyId);
  expect((await t.client().get(`/properties/${first.propertyId}`)).body.frozen).toBe(true);

  const claim = `/staff/queues/offers/${joined.offerId}/claim`;
  expect((await two.post(claim, {})).status).toBe(200);
  const early = await one.post(`/staff/offers/${joined.offerId}/own-property`, { reason: "Two houses, one gate" });
  expect(early.body.code).toBe("CLAIMED");
  await two.delete(claim);
  const asked = await one.post(`/staff/offers/${joined.offerId}/own-property`, { reason: "Two houses, one gate" });
  const separated = await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect(separated.status).toBe(200);
  const own = separated.body.propertyId;
  expect(own).not.toBe(first.propertyId);
  for (const id of [first.propertyId, own]) {
    expect((await t.client().get(`/properties/${id}`)).body).toMatchObject({ frozen: false });
    expect((await t.client().get(`/properties/${id}`)).body.sellers).toHaveLength(1);
  }
  expect((await right.get(`/offers/${first.offerId}`)).body.status).toBe("live");
  expect((await second.get(`/offers/${joined.offerId}`)).body.status).toBe("live");
  const { rows } = await t.owner.query("select outcome from match_decision where property_id = $1", [own]);
  expect(rows).toEqual([{ outcome: "different" }]);
  // Alone on its property, there is nothing to take it apart from.
  const again = await one.post(`/staff/offers/${joined.offerId}/own-property`, { reason: "Once more" });
  expect(again.body.code).toBe("WRONG_STEP");
});

test("when the first seller leaves, the page takes the facts of the one who stays, and both can be corrected", async () => {
  const [one, two] = await make.reviewers();
  const home = await make.home();
  const first = await make.live(await t.signIn("Leaves"), { property: home });
  const stays = await t.signIn("Stays");
  // About 55 metres away.
  const latitude = home.latitude + 0.0005;
  expect((await make.live(stays, { property: { ...home, latitude } })).propertyId).toBe(first.propertyId);
  const asked = await one.post(`/staff/offers/${first.offerId}/own-property`, { reason: "Two houses, one number" });
  expect((await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" })).status).toBe(200);
  expect((await t.client().get(`/properties/${first.propertyId}`)).body.latitude).toBeCloseTo(latitude, 6);

  // The other home has the same number and is near, but staff said that it is another.
  const change = await stays.post(`/properties/${first.propertyId}/corrections`, {
    proposed: { latitude: latitude + 0.0002 },
    reason: "The gate is further north",
  });
  const decided = await one.post(`/staff/corrections/${change.body.id}/decision`, {
    result: "passed",
    reason: "Matches the map",
  });
  expect(decided.status).toBe(200);
});

/** Every column that names a property, as the database knows them. A new one must be taught to merging. */
const PLACES = [
  "audit_event.subject_id",
  "comparison_item.property_id",
  "complaint.subject_id",
  "fee_line.refunded_property",
  "land_record.property_id",
  "legal_order.subject_id",
  "match_decision.candidate_id",
  "match_decision.property_id",
  "offer.property_id",
  "property.merged_into",
  "property.project_id",
  "property_change.property_id",
  "property_correction.property_id",
  "property_identity.property_id",
  "property_merge.from_property",
  "property_merge.into_property",
  "property_submission.property_id",
  "property_viewer.property_id",
  "referral.property_id",
  "saved_property.property_id",
  "search_row.property_id",
  "staff_access.subject_id",
  "staff_approval.subject_id",
];
/** What is written once and keeps what was true then. */
/** The marks of viewers are coded for one property, so they cannot move. */
const HISTORY = [
  "audit_event",
  "property_change",
  "property_merge",
  "property_viewer",
  "staff_access",
  "staff_approval",
];
/** Worked out from the others, every few seconds. */
const DERIVED = ["search_row"];
/** Times and counters that move with every check. */
const MOVING = ["updated_at", "version", "published_at", "authority_checked_at", "availability_confirmed_at"];

async function places() {
  const { rows } = await t.owner.query(
    `select c.conrelid::regclass::text || '.' || a.attname as name
       from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
      where c.contype = 'f' and c.confrelid = 'property'::regclass
     union
     select table_name || '.subject_id' from information_schema.columns
      where table_schema = 'public' and column_name = 'subject_type'`,
  );
  return rows.map((row) => row.name as string).sort();
}

/** The rows of every such table that speak of one of these properties. */
async function snapshot(ids: string[], skip: string) {
  const found: Record<string, string[]> = {};
  const tables = new Set((await places()).map((name) => name.split(".")[0]!));
  for (const table of [...tables].filter((name) => ![...HISTORY, ...DERIVED].includes(name))) {
    const { rows } = await t.owner.query(`select to_jsonb(x) as row from ${table} x`);
    found[table] = rows
      .map(({ row }) => {
        for (const column of MOVING) delete row[column];
        return JSON.stringify(row);
      })
      .filter((row) => ids.some((id) => row.includes(id)) && !row.includes(skip))
      .sort();
  }
  return found;
}

const count = async (query: string, values: unknown[]) =>
  Number((await t.owner.query(`select count(*) from ${query}`, values)).rows[0].count);

const addMatch = async (propertyId: string, candidateId: string, outcome = "waiting") =>
  (
    await t.owner.query(
      `insert into match_decision (property_id, candidate_id, score, signals, outcome)
       values ($1, $2, 0.9, '{}', $3) returning id`,
      [propertyId, candidateId, outcome],
    )
  ).rows[0].id as string;

const statusOfProperty = async (id: string) =>
  (await t.owner.query("select status::text from property where id = $1", [id])).rows[0].status as string;

/** One reviewer asks, the other agrees. */
async function merge(matchId: string) {
  const [one, two] = await make.reviewers();
  const asks = await one.post(`/staff/matches/${matchId}/decision`, { same: true, reason: "Same gate and well" });
  const done = await two.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" });
  expect(done.status).toBe(200);
  return done.body.mergeId as string;
}

async function separate(mergeId: string) {
  const [one, two] = await make.reviewers();
  const asks = await one.post(`/staff/merges/${mergeId}/undo`, { reason: "They are two places" });
  expect(asks.status).toBe(200);
  expect((await two.post(`/staff/approvals/${asks.body.id}`, { decision: "approved" })).status).toBe(200);
}

async function liveOne(name: string) {
  const seller = await t.signIn(name);
  return { seller, ...(await make.live(seller)) };
}

test("merging moves every reference and separating puts each one back", { timeout: 60_000 }, async () => {
  expect(await places()).toEqual(PLACES);

  const kept = await liveOne("Kept");
  const gone = await liveOne("Gone");
  const third = await liveOne("Third");
  const fourth = await liveOne("Fourth");
  const [a, b, c, d] = [kept, gone, third, fourth].map((row) => row.propertyId) as [string, string, string, string];
  const match = await addMatch(b, a);
  const toThird = await addMatch(b, c);
  await addMatch(a, d, "different");
  const toFourth = await addMatch(b, d);
  await make.evaluate(gone.offerId);

  const [both, one] = [await t.signIn("Saved both"), await t.signIn("Saved one")];
  await t.owner.query("insert into saved_property values ($1, $2), ($1, $3), ($4, $3)", [both.id, a, b, one.id]);
  await t.owner.query("insert into comparison_item values ($1, 1, $2), ($1, 2, $3), ($4, 3, $3)", [
    both.id,
    a,
    b,
    one.id,
  ]);
  await t.owner.query("insert into land_record (property_id, source, record) values ($1, 'register', '{}')", [b]);
  const professional = await t.owner.query(
    "insert into professional (kind, name, licence, state_code) values ('lawyer', 'A', 'L1', 'CG') returning id",
  );
  await t.owner.query(
    "insert into referral (account_id, professional_id, property_id, payment_disclosed) values ($1, $2, $3, false)",
    [one.id, professional.rows[0].id, b],
  );
  await t.owner.query(
    "insert into property_correction (property_id, requested_by, proposed, reason) values ($1, $2, '{}', 'Area')",
    [b, gone.seller.id],
  );
  expect(
    (
      await one.post("/complaints", {
        category: "fake_listing",
        subjectType: "property",
        subjectId: b,
        description: "Not there",
      })
    ).status,
  ).toBe(201);
  const [reviewer] = await make.reviewers();
  await t.owner.query(
    `insert into legal_order (kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by)
     values ('court', 'District court', 'C-1', 'Keep the record', 'property', $1, now(), now() + interval '2 days', $2)`,
    [b, reviewer.id],
  );
  // Joined into the record that goes, some time before.
  const earlier = await t.owner.query(
    `insert into property select (jsonb_populate_record(p, jsonb_build_object(
       'id', uuidv7(), 'status', 'merged', 'merged_into', p.id))).* from property p where p.id = $1 returning id`,
    [b],
  );

  const ids = [a, b, c, d, earlier.rows[0].id as string];
  const before = await snapshot(ids, match);
  const mergeId = await merge(match);

  for (const name of PLACES) {
    const [table, column] = name.split(".") as [string, string];
    if (HISTORY.includes(table) || table === "match_decision") continue;
    expect([name, await count(`${table} where ${column} = $1`, [b])]).toEqual([name, 0]);
  }
  expect(await count("match_decision where outcome = 'waiting' and $1 in (property_id, candidate_id)", [b])).toBe(0);
  const decided = await t.owner.query("select id, property_id, candidate_id, outcome from match_decision");
  const of = (id: string) => decided.rows.find((row) => row.id === id);
  expect([of(toThird).property_id as string, of(toThird).candidate_id as string].sort()).toEqual([a, c].sort());
  expect(of(toFourth).outcome).toBe("different");
  expect(await count("saved_property where account_id = $1", [both.id])).toBe(1);
  expect(await count("comparison_item where account_id = $1", [both.id])).toBe(1);
  // Two proven owners now sell one property.
  expect(await statusOfProperty(a)).toBe("frozen");

  await separate(mergeId);
  expect(await snapshot(ids, match)).toEqual(before);
  expect(await statusOfProperty(a)).toBe("open");
  expect((await t.client().get(`/properties/${b}`)).body.movedTo).toBeUndefined();
});

test("a freeze follows the joined record and returns to where it was", async () => {
  const kept = await liveOne("Open one");
  const gone = await liveOne("Frozen one");
  const match = await addMatch(gone.propertyId, kept.propertyId);
  await t.owner.query("update property set status = 'frozen' where id = $1", [gone.propertyId]);
  const mergeId = await merge(match);
  expect(await statusOfProperty(kept.propertyId)).toBe("frozen");
  await separate(mergeId);
  expect(await statusOfProperty(kept.propertyId)).toBe("open");
  expect(await statusOfProperty(gone.propertyId)).toBe("frozen");
});

test("a merge is separated only after the later merges of the record that stayed", async () => {
  const [last, middle, first] = [await liveOne("Last"), await liveOne("Middle"), await liveOne("First")];
  const early = await merge(await addMatch(first.propertyId, middle.propertyId));
  const late = await merge(await addMatch(middle.propertyId, last.propertyId));
  const [reviewer] = await make.reviewers();
  const refused = await reviewer.post(`/staff/merges/${early}/undo`, { reason: "Too early to do" });
  expect(refused.body.code).toBe("WRONG_STEP");
  await separate(late);
  await separate(early);
  expect(
    await count("property where status = 'merged' and id = any($1)", [[first.propertyId, middle.propertyId]]),
  ).toBe(0);
});

test("the list of joined properties is for reviewers", async () => {
  const [reviewer] = await make.reviewers();
  const member = await t.signIn("Member");
  expect((await member.get("/staff/merges")).status).toBe(403);
  expect((await reviewer!.get("/staff/merges")).body.items).toBeInstanceOf(Array);
});

test("a reviewer with an offer on a joined property decides nothing about joining it or taking it apart", async () => {
  const [one, two] = await make.reviewers();
  const selling = await make.staffMember("reviewer", "Selling reviewer");
  const seller = await t.signIn("Kept property");
  const kept = await make.live(selling);
  const old = await make.live(seller);
  const {
    rows: [match],
  } = await t.owner.query(
    "insert into match_decision (property_id, candidate_id, score, signals, outcome) values ($1, $2, 0.9, '{}', 'waiting') returning id",
    [old.propertyId, kept.propertyId],
  );
  const asked = await one.post(`/staff/matches/${match.id}/decision`, { same: true, reason: "One and the same" });
  const decide = (who: typeof one, id: string, decision: string) => who.post(`/staff/approvals/${id}`, { decision });
  for (const decision of ["approved", "refused"]) {
    expect((await decide(selling, asked.body.id, decision)).body.code).toBe("NOT_ALLOWED");
  }
  const merged = await decide(two, asked.body.id, "approved");
  expect(merged.status).toBe(200);
  const apart = await one.post(`/staff/offers/${old.offerId}/own-property`, { reason: "Two houses, one gate" });
  expect((await decide(selling, apart.body.id, "refused")).body.code).toBe("NOT_ALLOWED");
  expect((await decide(two, apart.body.id, "refused")).status).toBe(200);
  const undo = `/staff/merges/${merged.body.mergeId}/undo`;
  expect((await selling.post(undo, { reason: "I want mine back" })).body.code).toBe("NOT_ALLOWED");
  const wanted = await one.post(undo, { reason: "They are two houses" });
  for (const decision of ["approved", "refused"]) {
    expect((await decide(selling, wanted.body.id, decision)).body.code).toBe("NOT_ALLOWED");
  }
  expect((await decide(two, wanted.body.id, "approved")).status).toBe(200);
});
