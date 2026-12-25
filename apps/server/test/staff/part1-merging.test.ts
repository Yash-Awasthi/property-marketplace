import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let one: Client;
let two: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [one, two] = await make.reviewers();
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const agree = async (asked: { status: number; body: { id: string } }) => {
  expect(asked.status).toBeLessThan(300);
  const done = await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect(done.status).toBe(200);
  return done.body;
};
async function merge(from: string, into: string) {
  const { rows } = await t.owner.query(
    `insert into match_decision (property_id, candidate_id, score, signals, outcome)
     values ($1, $2, 0.9, '{}', 'waiting') returning id`,
    [from, into],
  );
  const asked = await one.post(`/staff/matches/${rows[0].id}/decision`, { same: true, reason: "Same gate and well" });
  return (await agree(asked)).mergeId as string;
}
const undo = async (id: string) => agree(await one.post(`/staff/merges/${id}/undo`, { reason: "They are two places" }));
const offer = async (id: string) =>
  (
    await t.owner.query("select status::text, closed_reason as reason, property_id as place from offer where id = $1", [
      id,
    ])
  ).rows[0];

test("undoing a merge brings back why an offer was paused", async () => {
  const seller = await t.signIn("Two records");
  const [kept, gone] = [await make.live(seller), await make.live(seller)];
  await one.post(`/staff/offers/${gone.offerId}/action`, { action: "pause", reason: "wrong_facts" });
  await t.owner.query("update offer set status = 'draft', closed_reason = 'price' where id = $1", [kept.offerId]);
  await t.owner.query("update offer set status = 'live', closed_reason = null where id = $1", [kept.offerId]);

  const id = await merge(gone.propertyId, kept.propertyId);
  expect(await offer(gone.offerId)).toMatchObject({ status: "closed", reason: "merged", place: kept.propertyId });
  await undo(id);
  expect(await offer(gone.offerId)).toEqual({ status: "paused", reason: "staff:wrong_facts", place: gone.propertyId });
  expect((await seller.post(`/offers/${gone.offerId}/confirm-availability`)).body.code).toBe("WRONG_STEP");
});

test("a pause that ends by itself ends by itself after an undone merge", async () => {
  const seller = await t.signIn("Closed state");
  const [kept, gone] = [await make.live(seller), await make.live(seller)];
  await t.owner.query("update offer set status = 'paused', closed_reason = 'state_closed' where id = $1", [
    gone.offerId,
  ]);
  await undo(await merge(gone.propertyId, kept.propertyId));
  expect(await make.statusOf(gone.offerId)).toBe("live");
});

test("the offer furthest along stays, whichever record it was on, and the seller is told", async () => {
  const seller = await t.signIn("Draft and live");
  const gone = await make.live(seller);
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const draft = { offerId: made.body.id as string, propertyId: made.body.propertyId as string };
  const id = await merge(gone.propertyId, draft.propertyId);
  expect(await offer(gone.offerId)).toMatchObject({ status: "live", place: draft.propertyId });
  expect(await offer(draft.offerId)).toMatchObject({ status: "closed", reason: "merged", place: draft.propertyId });
  const told = await t.owner.query(
    "select data ->> 'offerId' as stays from notification where account_id = $1 and template = 'offers_joined' and channel = 'site'",
    [seller.id],
  );
  expect(told.rows).toEqual([{ stays: gone.offerId }]);

  await undo(id);
  expect(await offer(gone.offerId)).toMatchObject({ status: "live", place: gone.propertyId });
  expect(await offer(draft.offerId)).toEqual({ status: "draft", reason: null, place: draft.propertyId });
});

test("undoing an older merge leaves an offer on the property that staff gave it since", async () => {
  const [stays, moves] = [await t.signIn("Stays on B"), await t.signIn("Gets C")];
  const [b, a] = [await make.live(stays), await make.live(moves)];
  const id = await merge(a.propertyId, b.propertyId);
  const own = (await agree(await one.post(`/staff/offers/${a.offerId}/own-property`, { reason: "Another house" })))
    .propertyId as string;
  await undo(id);
  expect(await offer(a.offerId)).toMatchObject({ status: "live", place: own });
  const said = await t.owner.query("select property_id as place from property_submission where offer_id = $1", [
    a.offerId,
  ]);
  expect(said.rows).toEqual([{ place: own }]);
  expect((await t.client().get(`/properties/${own}`)).body.sellers).toHaveLength(1);
  expect(await offer(b.offerId)).toMatchObject({ status: "live", place: b.propertyId });
});
