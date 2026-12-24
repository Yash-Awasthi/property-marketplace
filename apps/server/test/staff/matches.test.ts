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
    sellerRole: "owner",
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
  await second.post(`/offers/${made.body.id}/submit`);
  await one.post(`/staff/authority/${paper.body.id}/decision`, { result: "passed", reason: "Papers fine" });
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

test("the list of joined properties is for reviewers", async () => {
  const [reviewer] = await make.reviewers();
  const member = await t.signIn("Member");
  expect((await member.get("/staff/merges")).status).toBe(403);
  expect((await reviewer!.get("/staff/merges")).body.items).toBeInstanceOf(Array);
});
