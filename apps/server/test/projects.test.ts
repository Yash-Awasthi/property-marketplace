import { afterAll, beforeAll, expect, test } from "vitest";
import { buildSearch } from "../src/clock.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let builder: Client;
let offerId: string;
let projectId: string;
let spot: { localityId: string; latitude: number; longitude: number };

const RERA = "CG/2026/000111";

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  builder = await t.signIn("Builder");
  spot = await make.spot();
  const property = {
    ...(await make.home(spot)),
    type: "project",
    typedAddress: "Plot 4, Shankar Nagar, Raipur",
    projectName: "Green Court",
    area: { value: 90_000, unit: "sqft" },
    bedrooms: undefined,
    details: { totalUnits: 240 },
    identity: { reraNumber: RERA },
  };
  ({ offerId, propertyId: projectId } = await make.live(builder, { role: "builder", property }));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const add = async (path: string, body: object, who = builder) =>
  who.post(`/offers/${offerId}/project/${path}`, body, await make.version(offerId));
const change = async (path: string, body: object) =>
  builder.put(`/offers/${offerId}/project/${path}`, body, await make.version(offerId));
const shown = () => t.client().get(`/projects/${projectId}`);
const type = (name: string, more: object = {}) => ({ name, bedrooms: 2, carpetSqft: 650, ...more });

test("twenty unit types and three registrations are shown, and no price is without its date", async () => {
  for (let i = 1; i <= 20; i++) {
    const made = await add("unit-types", type(`Type ${i}`, i % 2 ? { pricePaise: 30_00_000_00 + i } : {}));
    expect(made.status).toBe(200);
  }
  await add("registrations", { number: RERA, covers: "Towers A and B", endsOn: "2031-03-31" });
  await add("registrations", { number: "CG/2020/000007", covers: "Tower C", endsOn: "2024-01-31" });
  await add("registrations", { number: "CG/2027/000300" });

  const { status, body } = await shown();
  expect(status).toBe(200);
  expect(body).toMatchObject({ name: "Green Court", reraNumber: RERA, totalUnits: 240, builder: { name: "Builder" } });
  expect(body.unitTypes).toHaveLength(20);
  for (const row of body.unitTypes) expect(row.pricePaise === null).toBe(row.priceOn === null);
  expect(body.unitTypes[0]).not.toHaveProperty("planMediaId");
  expect(body.registrations.map((row: { ended: boolean; checked: boolean }) => [row.ended, row.checked])).toEqual([
    [false, true],
    [true, false],
    [false, false],
  ]);
});

test("a price and a number left keep their date until they change", async () => {
  const first = (await builder.get(`/offers/${offerId}/project`)).body.unitTypes[0];
  await t.owner.query(
    "update project_unit_type set price_on = '2025-05-05', units_left = 5, left_on = '2025-05-05' where id = $1",
    [first.id],
  );
  const same = type(first.name, { pricePaise: first.pricePaise, unitsLeft: 5, unitsTotal: 10 });
  const kept = (await change(`unit-types/${first.id}`, same)).body.unitTypes[0];
  expect([kept.priceOn, kept.leftOn].every((on) => on.startsWith("2025-05-0"))).toBe(true);

  const moved = (await change(`unit-types/${first.id}`, { ...same, pricePaise: 31_00_000_00, unitsLeft: 4 })).body
    .unitTypes[0];
  expect(moved.priceOn.startsWith("2025")).toBe(false);
  expect(moved.leftOn.startsWith("2025")).toBe(false);

  const none = (await change(`unit-types/${first.id}`, type(first.name))).body.unitTypes[0];
  expect(none).toMatchObject({ pricePaise: null, priceOn: null, unitsLeft: null, leftOn: null });
});

test("progress shows its latest entry with its photos", async () => {
  const { rows } = await t.owner.query("select id from media where offer_id = $1 order by id", [offerId]);
  await add("progress", { stage: "foundation", happenedOn: "2026-01-10", mediaIds: [rows[0].id] });
  const second = await add("progress", {
    stage: "structure",
    percent: 40,
    note: "Third floor slab is done.",
    happenedOn: "2026-06-01",
    mediaIds: [rows[1].id],
  });
  expect(second.status).toBe(200);
  const { progress } = (await shown()).body;
  expect(progress).toMatchObject({ stage: "structure", percent: 40, happenedOn: "2026-06-01" });
  expect(progress.photos.map((photo: { id: string }) => photo.id)).toEqual([rows[1].id]);
  const gone = await builder.delete(`/offers/${offerId}/project/progress/${progress.id}`, await make.version(offerId));
  expect(gone.status).toBe(200);
  expect((await shown()).body.progress.stage).toBe("foundation");

  const other = await t.signIn("Photo owner");
  const theirs = await make.live(other);
  const photo = (await t.owner.query("select id from media where offer_id = $1 limit 1", [theirs.offerId])).rows[0].id;
  const refused = await add("progress", { stage: "ready", happenedOn: "2026-06-02", mediaIds: [photo] });
  expect(refused.body.problems.mediaIds.code).toBe("wrong_choice");
});

test("progress of a day that has not come is refused", async () => {
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const refused = await add("progress", { stage: "ready", happenedOn: tomorrow });
  expect(refused.body.problems.happenedOn.code).toBe("time_past");
});

test("only the builder changes the project, on the version they saw", async () => {
  const stranger = await t.signIn("Stranger");
  expect((await add("unit-types", type("Mine"), stranger)).status).toBe(404);
  expect((await stranger.get(`/offers/${offerId}/project`)).status).toBe(404);
  const broker = await t.signIn("Broker on the project");
  const own = await broker.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "broker",
    propertyId: projectId,
  });
  const refused = await broker.post(
    `/offers/${own.body.id}/project/unit-types`,
    type("Mine"),
    await make.version(own.body.id),
  );
  expect(refused.body.code).toBe("NOT_ALLOWED");
  const stale = await builder.post(`/offers/${offerId}/project/unit-types`, type("Late"), { "if-match": '"1"' });
  expect(stale.body.code).toBe("CHANGED");
  expect((await add("unit-types", type("Type 2"))).body.problems.name.code).toBe("unit_type_twin");
  const twice = await add("registrations", { number: RERA });
  expect(twice.body.problems.number.code).toBe("registration_twin");
});

test("every free text is checked for numbers and conditions", async () => {
  const phone = "Call 98261 98261";
  const cases: [string, object, string][] = [
    ["unit-types", type(phone), "name"],
    ["progress", { stage: "ready", happenedOn: "2026-06-01", note: phone }, "note"],
    ["registrations", { number: "CG/1111", covers: phone }, "covers"],
    ["registrations", { number: phone }, "number"],
  ];
  for (const [path, body, field] of cases) {
    expect((await add(path, body)).body.problems[field].code).toBe("contact_in_text");
  }
  const note = { stage: "ready", happenedOn: "2026-06-01", note: "Only for Hindu families." };
  expect((await add("progress", note)).body.problems.note.code).toBe("words");
});

test("a flat joins a project that is near, and moves with it when the project is merged", async () => {
  const seller = await t.signIn("Flat seller");
  const flat = {
    ...(await make.home({ localityId: spot.localityId, latitude: spot.latitude + 0.002, longitude: spot.longitude })),
    type: "flat",
    bedrooms: 2,
    identity: { building: "Green Court", tower: "B", unit: "402" },
  };
  const far = await seller.post("/properties/match", { ...flat, latitude: spot.latitude + 0.05, projectId });
  expect(far.body.problems.projectId.code).toBe("wrong_choice");
  const home = await seller.post("/properties/match", { ...(await make.home(spot)), projectId });
  expect(home.status).toBe(400);
  const near = await t.client().get(`/projects/near?latitude=${flat.latitude}&longitude=${flat.longitude}`);
  expect(near.body.items).toContainEqual({ id: projectId, name: "Green Court" });

  const made = await make.live(seller, { property: { ...flat, projectId } });
  expect((await shown()).body.flats).toMatchObject([
    { id: made.propertyId, type: "flat", tower: "B", intent: "sale", pricePaise: make.SALE.pricePaise },
  ]);

  // The same project, listed once more as another record.
  const linked = async () =>
    (await t.owner.query("select project_id from property where id = $1", [made.propertyId])).rows[0].project_id;
  const { rows } = await t.owner.query(
    `insert into property select (jsonb_populate_record(p, jsonb_build_object('id', uuidv7()))).*
     from property p where p.id = $1 returning id`,
    [projectId],
  );
  const kept = rows[0].id as string;
  const match = await t.owner.query(
    `insert into match_decision (property_id, candidate_id, score, signals, outcome)
     values ($1, $2, 0.9, '{}', 'waiting') returning id`,
    [projectId, kept],
  );
  const [one, two] = await make.reviewers();
  const asked = await one.post(`/staff/matches/${match.rows[0].id}/decision`, { same: true, reason: "One project" });
  const merged = await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect(merged.status).toBe(200);
  expect(await linked()).toBe(kept);
  expect((await shown()).body).toEqual({ movedTo: kept });

  const undo = await one.post(`/staff/merges/${merged.body.mergeId}/undo`, { reason: "Two projects" });
  await two.post(`/staff/approvals/${undo.body.id}`, { decision: "approved" });
  expect(await linked()).toBe(projectId);
});

const flatAt = async (unit: string) => ({
  ...(await make.home({ localityId: spot.localityId, latitude: spot.latitude - 0.002, longitude: spot.longitude })),
  type: "flat",
  bedrooms: 2,
  identity: { building: "Green Court", tower: "C", unit },
});
const projectOfRecord = async (id: string) =>
  (await t.owner.query("select project_id from property where id = $1", [id])).rows[0].project_id as string | null;

test("a record listed before its project was named takes it, and keeps it", async () => {
  const flat = await flatAt("701");
  const first = await make.live(await t.signIn("Early seller"), { property: flat });
  expect(await projectOfRecord(first.propertyId)).toBeNull();
  const listAgain = async (name: string) =>
    (await t.signIn(name)).post("/offers", {
      publicPlace: "1",
      intent: "sale",
      sellerRole: "representative",
      property: { ...flat, projectId },
    });
  expect((await listAgain("Later seller")).body).toMatchObject({ propertyId: first.propertyId, joined: true });
  const byId = await (await t.signIn("Names it by its id")).post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    propertyId: first.propertyId,
    projectId,
  });
  expect(byId.status).toBe(201);
  // The word of somebody without proof changes nothing for the others.
  expect(await projectOfRecord(first.propertyId)).toBeNull();
  const proven = await make.live(await t.signIn("Proven seller"), {
    role: "representative",
    property: { ...flat, projectId },
  });
  expect(proven).toMatchObject({ propertyId: first.propertyId, status: "live" });
  expect(await projectOfRecord(first.propertyId)).toBe(projectId);

  const { rows } = await t.owner.query(
    `insert into property select (jsonb_populate_record(p, jsonb_build_object('id', uuidv7()))).*
     from property p where p.id = $1 returning id`,
    [projectId],
  );
  await t.owner.query("update property set project_id = $2 where id = $1", [first.propertyId, rows[0].id]);
  expect((await listAgain("Third seller")).status).toBe(201);
  await make.evaluate(proven.offerId);
  expect(await projectOfRecord(first.propertyId)).toBe(rows[0].id);

  // A project that was merged since is followed to the one that stays.
  await t.owner.query("update property set project_id = null where id = $1", [first.propertyId]);
  await t.owner.query("update property set status = 'merged', merged_into = $2 where id = $1", [projectId, rows[0].id]);
  await make.evaluate(proven.offerId);
  expect(await projectOfRecord(first.propertyId)).toBe(rows[0].id);
  await t.owner.query("update property set status = 'open', merged_into = null where id = $1", [projectId]);
});

test("the kept record takes the project of the merged one, and undoing takes it back", async () => {
  const kept = await make.live(await t.signIn("Without project"), { property: await flatAt("801") });
  const gone = await make.live(await t.signIn("With project"), { property: { ...(await flatAt("802")), projectId } });
  const match = await t.owner.query(
    `insert into match_decision (property_id, candidate_id, score, signals, outcome)
     values ($1, $2, 0.9, '{}', 'waiting') returning id`,
    [gone.propertyId, kept.propertyId],
  );
  const [one, two] = await make.reviewers();
  const asked = await one.post(`/staff/matches/${match.rows[0].id}/decision`, { same: true, reason: "One flat" });
  const merged = await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect(merged.status).toBe(200);
  expect(await projectOfRecord(kept.propertyId)).toBe(projectId);

  const undo = await one.post(`/staff/merges/${merged.body.mergeId}/undo`, { reason: "Two flats" });
  await two.post(`/staff/approvals/${undo.body.id}`, { decision: "approved" });
  expect(await projectOfRecord(kept.propertyId)).toBeNull();
  expect(await projectOfRecord(gone.propertyId)).toBe(projectId);
});

test("property pages name the project page, and search engines get one address for a project", async () => {
  const page = async (id: string) => (await t.client().get(`/properties/${id}`)).body;
  const flat = await make.live(await t.signIn("Linked seller"), { property: { ...(await flatAt("901")), projectId } });
  const link = { id: projectId, name: "Green Court" };
  expect((await page(projectId)).project).toEqual(link);
  expect((await page(flat.propertyId)).project).toEqual(link);

  const listed = async (group: string) => {
    const { groups } = (await t.client().get("/sitemap")).body as { groups: string[] };
    const parts = groups.filter((name) => name.startsWith(`${group}-`));
    const replies = await Promise.all(parts.map((name) => t.client().get(`/sitemap/${name}`)));
    return replies.flatMap((reply) => reply.body.items.map((item: { id: string }) => item.id));
  };
  await buildSearch(make.worker, 60_000);
  expect(await listed("projects")).toEqual([projectId]);
  expect(await listed("properties")).toContain(flat.propertyId);
  expect(await listed("properties")).not.toContain(projectId);

  await t.owner.query(`update property set details = details || '{"demonstration": true}' where id = $1`, [projectId]);
  expect(await listed("projects")).toEqual([]);
  await t.owner.query("update property set details = details - 'demonstration' where id = $1", [projectId]);
});
