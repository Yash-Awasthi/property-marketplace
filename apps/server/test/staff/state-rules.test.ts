import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { applyStateRules } from "../../src/clock/states.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

/** Offers whose next decision fails. */
const broken = vi.hoisted(() => new Set<string>());
vi.mock("../../src/publishing.ts", async (original) => {
  const real = await original<typeof import("../../src/publishing.ts")>();
  const evaluateOffer: typeof real.evaluateOffer = (trx, id) => {
    if (broken.has(id)) throw new Error("this offer is broken");
    return real.evaluateOffer(trx, id);
  };
  return { ...real, evaluateOffer };
});

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let second: Client;
let rule: Record<string, unknown>;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Admin");
  second = await t.signIn("Second admin");
  await t.makeStaff(admin.id, "admin");
  await t.makeStaff(second.id, "admin");
  const { items } = (await admin.get("/staff/state-rules")).body;
  rule = {
    openToPublic: false,
    rules: items.find((item: { stateCode: string }) => item.stateCode === "CG").rules,
    sources: [{ title: "Gazette", url: "https://example.in/act", checkedOn: "2026-12-01" }],
    reviewedBy: "A lawyer",
    effectiveFrom: "2026-01-01",
    reason: "First rules",
  };
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const save = (stateCode: string, more: object = {}) =>
  admin.post("/staff/state-rules", { ...rule, stateCode, ...more });
const decide = (id: string, who = second, decision = "approved") =>
  who.post(`/staff/state-rules/proposals/${id}`, { decision, reason: "Checked the papers" });

test("state rules change as new versions with a source and start date", async () => {
  expect((await save("OD", { sources: [] })).status).toBe(400);
  expect((await save("OD")).body.version).toBe(1);
  expect((await save("OD", { effectiveFrom: "2099-01-01" })).body.version).toBe(2);
  expect((await save("OD", { baseVersion: 1 })).body.code).toBe("CHANGED");
  const states = (await t.client().get("/states")).body.items;
  expect(states.find((state: { stateCode: string }) => state.stateCode === "OD").version).toBe(1);
  expect((await admin.get("/staff/audit?action=state_rules")).body.items).toHaveLength(2);
});

test("a note on a source is kept", async () => {
  const sources = [
    { title: "Gazette", url: "https://example.in/act", checkedOn: "2026-12-01", note: "Only the schedule was read" },
  ];
  expect((await save("SK", { sources })).status).toBeLessThan(300);
  const { items } = (await admin.get("/staff/state-rules")).body;
  expect(items.find((item: { stateCode: string }) => item.stateCode === "SK").sources).toEqual(sources);
});

test("a state opens only with places and a second person", async () => {
  expect((await save("ML", { openToPublic: true })).body.code).toBe("PLACES_NEEDED");
  await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, kind, search_keys)
     values ('mz-t', 'MZ', 'Aizawl', 'Aizawl', 23.73, 92.72, 'city', 'jvl')`,
  );
  const asked = await save("MZ", { openToPublic: true });
  expect(asked.status).toBe(202);
  expect((await save("MZ")).body.code).toBe("CHANGED");
  expect((await decide(asked.body.proposalId, admin)).body.code).toBe("SECOND_PERSON");
  expect(
    (await t.client().get("/states")).body.items.map((state: { stateCode: string }) => state.stateCode),
  ).not.toContain("MZ");
  expect((await decide(asked.body.proposalId, admin, "refused")).status).toBe(200);
  expect((await decide(asked.body.proposalId)).body.code).toBe("WRONG_STEP");
});

test("closing pauses the offers of a state, and opening brings them back and tells who asked", async () => {
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, kind, search_keys)
     values ('ga-t', 'GA', 'North Goa', 'Panaji', 15.49, 73.83, 'city', 'pnj') returning id`,
  );
  const waiting = await t.signIn("Waiting for Goa");
  expect((await waiting.post("/states/GA/interest")).status).toBe(204);
  expect((await admin.get("/staff/state-rules")).body.waiting.GA).toBe(1);

  const open = async () => decide((await save("GA", { openToPublic: true })).body.proposalId);
  expect((await open()).body.version).toBe(1);
  await applyStateRules(make.worker);
  const told = await t.owner.query("select 1 from notification where account_id = $1 and template = 'state_opened'", [
    waiting.id,
  ]);
  expect(told.rows.length).toBeGreaterThan(0);
  expect((await admin.get("/staff/state-rules")).body.waiting.GA).toBeUndefined();

  const seller = await t.signIn("Goa seller");
  const { offerId, status } = await make.live(seller, {
    property: await make.home({
      localityId: rows[0].id,
      latitude: 15.49,
      longitude: 73.83,
      typedAddress: "MG Road, Panaji, Goa",
      pinCode: "403001",
    }),
  });
  expect(status).toBe("live");

  const closing = await save("GA");
  expect(closing.status).toBe(202);
  await applyStateRules(make.worker);
  expect(await make.statusOf(offerId)).toBe("live");
  await decide(closing.body.proposalId);
  await applyStateRules(make.worker);
  expect((await seller.get(`/offers/${offerId}`)).body).toMatchObject({
    status: "paused",
    closedReason: "state_closed",
  });

  await open();
  await applyStateRules(make.worker);
  expect(await make.statusOf(offerId)).toBe("live");
});

test("an offer that fails under a new version is tried three times and then left to a person", async () => {
  const seller = await t.signIn("Broken offer");
  const { offerId } = await make.live(seller);
  await t.owner.query(
    `update state_rule_set set applied_at = null, applied_upto = null
     where state_code = (select p.state_code from offer o join property p on p.id = o.property_id where o.id = $1)`,
    [offerId],
  );
  broken.add(offerId);
  const told = async () =>
    (
      await t.owner.query("select 1 from notification where template = 'work_set_aside' and data ->> 'offerId' = $1", [
        offerId,
      ])
    ).rows.length;
  for (let tries = 0; tries < 3; tries++) {
    expect(await told()).toBe(0);
    await expect(applyStateRules(make.worker)).rejects.toThrow("not decided again");
  }
  expect(await told()).toBeGreaterThan(0);
  await applyStateRules(make.worker);
  broken.clear();
});
