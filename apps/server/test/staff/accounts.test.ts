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

test("a person is found only by an exact number, by staff, with a reason that is kept", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Findable Person");
  const look = { who: person.phone, reason: "Asked for help by phone" };
  expect((await person.post("/staff/accounts/find", look)).status).toBe(403);
  expect((await reviewer!.post("/staff/accounts/find", { who: person.phone })).status).toBe(400);
  expect((await reviewer!.post("/staff/accounts/find", { ...look, who: "9000099999" })).status).toBe(404);

  const found = await reviewer!.post("/staff/accounts/find", look);
  expect(found.body).toMatchObject({ id: person.id, displayName: "Findable Person", status: "active", liveOffers: 0 });
  expect(JSON.stringify(found.body)).not.toContain(person.phone.slice(3));
  const { rows } = await t.owner.query(
    "select reason from audit_event where action = 'account.find' and subject_id = $1",
    [person.id],
  );
  expect(rows).toEqual([{ reason: look.reason }]);
});

test("a ban needs two people, ends sessions and hides offers", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Banned");
  const { propertyId } = await make.live(seller);
  const asked = await one.post(`/staff/accounts/${seller.id}/action`, { action: "suspend", reason: "Forged papers" });
  expect((await seller.get("/me")).status).toBe(200);
  await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" });
  expect((await seller.get("/me")).status).toBe(401);
  expect((await t.client().get(`/properties/${propertyId}`)).body.available).toBe(false);
  await t.client().post("/auth/codes", { contact: seller.phone });
  const back = await t.client().post("/auth/sessions", { contact: seller.phone, code: t.codeFor(seller.phone) });
  expect(back.body.code).toBe("ACCOUNT_CLOSED");
});
