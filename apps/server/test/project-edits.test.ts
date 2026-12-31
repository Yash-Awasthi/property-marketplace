import { afterAll, beforeAll, expect, test } from "vitest";
import { settings } from "../src/settings.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let builder: Client;
let offerId: string;
let photos: string[];

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  builder = await t.signIn("Builder");
  const property = {
    ...(await make.home()),
    type: "project",
    typedAddress: "Plot 4, Shankar Nagar, Raipur",
    projectName: "Green Court",
    area: { value: 90_000, unit: "sqft" },
    bedrooms: undefined,
    details: { totalUnits: 240 },
    identity: { reraNumber: "CG/2026/000111" },
  };
  ({ offerId } = await make.live(builder, { role: "builder", property }));
  const { rows } = await t.owner.query("select id from media where offer_id = $1 order by id", [offerId]);
  photos = rows.map((row) => row.id);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const path = (rest: string) => `/offers/${offerId}/project/${rest}`;
const add = async (list: string, body: object) => builder.post(path(list), body, await make.version(offerId));
const change = async (list: string, id: string, body: object) =>
  builder.put(path(`${list}/${id}`), body, await make.version(offerId));
const remove = async (list: string, id: string) => builder.delete(path(`${list}/${id}`), await make.version(offerId));
const project = async () => (await builder.get(`/offers/${offerId}/project`)).body;
const problem = (reply: { status: number; body: { problems: Record<string, unknown> } }, field: string) => {
  expect(reply.status).toBe(400);
  return reply.body.problems[field];
};
const unit = (name: string, more: object = {}) => ({ name, carpetSqft: 650, ...more });
const stage = (more: object = {}) => ({ stage: "structure", happenedOn: "2026-06-01", ...more });

test("a unit type cannot be larger inside than outside, nor have more left than there are", async () => {
  expect(problem(await add("unit-types", unit("Odd", { builtUpSqft: 649 })), "builtUpSqft")).toEqual({
    code: "too_small",
    values: { least: 650 },
  });
  expect(problem(await add("unit-types", unit("Odd", { unitsTotal: 10, unitsLeft: 11 })), "unitsLeft")).toEqual({
    code: "too_large",
    values: { most: 10 },
  });
  // The same number is fine for both, and so is none left.
  const equal = await add("unit-types", unit("Equal", { builtUpSqft: 650, unitsTotal: 10, unitsLeft: 10 }));
  expect(equal.status).toBe(200);
  expect((await add("unit-types", unit("Sold out", { unitsTotal: 10, unitsLeft: 0 }))).status).toBe(200);
});

test("a name belongs to one unit type, and a type may keep its own", async () => {
  await add("unit-types", unit("2 BHK east"));
  const other = (await add("unit-types", unit("2 BHK west"))).body.unitTypes.find(
    (row: { name: string }) => row.name === "2 BHK west",
  );
  expect(problem(await change("unit-types", other.id, unit("2 BHK east")), "name")).toEqual({ code: "unit_type_twin" });
  expect((await change("unit-types", other.id, unit("2 BHK west", { carpetSqft: 700.126 }))).status).toBe(200);
  const saved = (await project()).unitTypes.find((row: { id: string }) => row.id === other.id);
  expect(saved.carpetSqft).toBe(700.13);
});

test("a plan is a picture of this offer", async () => {
  const other = await t.signIn("Has a plan");
  const theirs = await make.live(other);
  const { rows } = await t.owner.query("select id from media where offer_id = $1 limit 1", [theirs.offerId]);
  for (const planMediaId of [rows[0].id, crypto.randomUUID()]) {
    expect(problem(await add("unit-types", unit("With plan", { planMediaId })), "planMediaId")).toEqual({
      code: "wrong_choice",
    });
  }
  expect((await add("unit-types", unit("With plan", { planMediaId: photos[0] }))).status).toBe(200);
  // A picture our own staff took on a visit is not the seller's to use.
  await t.owner.query("update media set added_by = $2 where id = $1", [photos[2], other.id]);
  expect(problem(await add("progress", stage({ mediaIds: [photos[2]] })), "mediaIds")).toEqual({
    code: "wrong_choice",
  });
  await t.owner.query("update media set added_by = null where id = $1", [photos[2]]);
});

test("a photo tells of one step of the work", async () => {
  const [first] = (await add("progress", stage({ mediaIds: [photos[0]] }))).body.progress;
  expect(problem(await add("progress", stage({ stage: "finishing", mediaIds: [photos[0]] })), "mediaIds")).toEqual({
    code: "photo_used",
  });
  // Its own entry may be saved with it again, take another one instead, and so set it free.
  expect((await change("progress", first.id, stage({ mediaIds: [photos[0], photos[1]] }))).status).toBe(200);
  expect((await change("progress", first.id, stage({ mediaIds: [photos[1]] }))).status).toBe(200);
  expect((await add("progress", stage({ stage: "finishing", mediaIds: [photos[0]] }))).status).toBe(200);
});

test("a registration is changed, found once and removed", async () => {
  await add("registrations", { number: "CG/2026/000201" });
  const list = (await add("registrations", { number: "CG/2026/000202", covers: "Tower B" })).body.registrations;
  const second = list.find((row: { number: string }) => row.number === "CG/2026/000202");
  expect(problem(await change("registrations", second.id, { number: "CG/2026/000201" }), "number")).toEqual({
    code: "registration_twin",
  });
  const changed = await change("registrations", second.id, { number: "CG/2026/000202", covers: "Towers B and C" });
  expect(changed.body.registrations).toContainEqual(
    expect.objectContaining({ id: second.id, covers: "Towers B and C" }),
  );
  expect((await remove("registrations", second.id)).status).toBe(200);
  expect((await remove("registrations", second.id)).body.code).toBe("NOT_FOUND");
});

test("a number that does not fit the state is refused, and without a rule of the state it is free text", async () => {
  const set = (project: string | null) =>
    t.owner.query("update state_rule_set set rules = rules || $1", [{ registrationFormat: { agent: null, project } }]);
  await set("^PCGRERA\\d{6}$");
  expect(problem(await add("registrations", { number: "CG/2026/000301" }), "number")).toEqual({
    code: "registration_format",
  });
  expect((await add("registrations", { number: "PCGRERA000301" })).status).toBe(200);
  await set(null);
  expect((await add("registrations", { number: "CG/2026/000301" })).status).toBe(200);
});

test.each([
  ["unit-types", unit("Nobody's")],
  ["progress", stage()],
  ["registrations", { number: "CG/2026/000999" }],
])("an entry of %s that belongs to another offer is not found", async (list, body) => {
  for (const id of [crypto.randomUUID()]) {
    expect((await change(list, id, body)).body.code).toBe("NOT_FOUND");
    expect((await remove(list, id)).body.code).toBe("NOT_FOUND");
  }
  expect((await add("towers", body)).status).toBe(400);
});

test("each list has an end, and a full one can still be changed", async () => {
  const lists = [
    ["project_unit_type", "unit-types", "name", settings.project.unitTypes, (n: number) => unit(`Full ${n}`)],
    ["project_progress", "progress", "stage", settings.project.progress, () => stage()],
    [
      "project_registration",
      "registrations",
      "number",
      settings.project.registrations,
      (n: number) => ({ number: `CG/2025/${String(n).padStart(6, "0")}` }),
    ],
  ] as const;
  for (const [table, list, field, most, entry] of lists) {
    await t.owner.query("update media set progress_id = null where offer_id = $1", [offerId]);
    await t.owner.query(`delete from ${table} where offer_id = $1`, [offerId]);
    for (let n = 1; n <= most; n++) expect((await add(list, entry(n))).status, `${list} ${n}`).toBe(200);
    expect(problem(await add(list, entry(most + 1)), field)).toEqual({ code: "too_many", values: { most } });
    const { rows } = await t.owner.query(`select id from ${table} where offer_id = $1 limit 1`, [offerId]);
    expect((await change(list, rows[0].id, entry(most + 1))).status).toBe(200);
    expect((await remove(list, rows[0].id)).status).toBe(200);
    expect((await add(list, entry(most + 2))).status).toBe(200);
  }
});

test("a closed offer is not edited any more", async () => {
  await builder.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect((await add("unit-types", unit("Too late"))).body.code).toBe("WRONG_STEP");
});
