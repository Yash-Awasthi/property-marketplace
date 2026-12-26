import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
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
  expect(found.body.roles).toEqual(["member"]);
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
  const decision = { decision: "approved" };
  expect((await two.post(`/staff/approvals/${asked.body.id}`, decision)).body.code).toBe("NOT_ALLOWED");
  const admin = await make.staffMember("admin");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(admin);
  expect((await admin.post(`/staff/approvals/${asked.body.id}`, decision)).status).toBe(200);
  expect((await seller.get("/me")).status).toBe(401);
  expect((await t.client().get(`/properties/${propertyId}`)).body.available).toBe(false);
  const back = await t.signIn("Banned", seller.phone);
  expect((await back.get("/me")).status).toBe(200);
  expect((await back.get("/conversations")).body.code).toBe("APPEAL_ONLY");
});

test("a colleague is restricted only by two administrators, and enough administrators stay", async () => {
  const [one] = await make.reviewers();
  const admins = [];
  for (const name of ["Admin A", "Admin B", "Admin C"]) admins.push(await make.staffMember("admin", name));
  const [a, b, c] = admins as [(typeof admins)[0], (typeof admins)[0], (typeof admins)[0]];
  if (env.STAFF_PASSKEY === "on") for (const admin of admins) await make.passkeySession(admin);
  // Those of other tests do not count.
  await t.owner.query("delete from account_role where role = 'admin' and account_id <> all($1)", [
    admins.map(({ id }) => id),
  ]);
  const helper = await make.staffMember("support");
  const restrict = (who: typeof one, id: string) =>
    who.post(`/staff/accounts/${id}/action`, { action: "restrict", reason: "Shared their session" });
  const approve = (who: typeof one, id: string) => who.post(`/staff/approvals/${id}`, { decision: "approved" });
  const statusOf = async (id: string) =>
    (await t.owner.query("select status::text from account where id = $1", [id])).rows[0].status;

  for (const target of [helper, c]) expect((await restrict(one, target.id)).body.code).toBe("NOT_ALLOWED");
  const asked = await restrict(a, helper.id);
  expect(asked.body.action).toBe("account.restrict");
  expect(await statusOf(helper.id)).toBe("active");
  expect((await approve(a, asked.body.id)).body.code).toBe("SECOND_PERSON");
  expect((await approve(one, asked.body.id)).body.code).toBe("NOT_ALLOWED");
  expect((await approve(b, asked.body.id)).status).toBe(200);
  expect(await statusOf(helper.id)).toBe("restricted");
  expect((await helper.get("/staff/access")).status).not.toBe(200);

  const restore = (who: typeof one) =>
    who.post(`/staff/accounts/${helper.id}/action`, { action: "restore", reason: "It was a mistake" });
  expect((await restore(one)).body.code).toBe("NOT_ALLOWED");
  const back = await restore(a);
  expect(back.body.action).toBe("account.restore");
  expect(await statusOf(helper.id)).toBe("restricted");
  expect((await approve(a, back.body.id)).body.code).toBe("SECOND_PERSON");
  expect((await approve(b, back.body.id)).status).toBe(200);
  expect(await statusOf(helper.id)).toBe("active");

  // Two requests at once must not leave fewer than two administrators.
  const first = await restrict(a, c.id);
  const second = await restrict(a, b.id);
  expect((await approve(b, first.body.id)).status).toBe(200);
  expect((await approve(b, second.body.id)).body.code).toBe("NOT_ALLOWED");
  expect((await restrict(a, b.id)).body.code).toBe("LAST_ADMIN");

  // A ban keeps two as well, and nobody refuses a ban of their own.
  const banB = await one.post(`/staff/accounts/${b.id}/action`, { action: "suspend", reason: "Shared their session" });
  expect((await approve(a, banB.body.id)).body.code).toBe("LAST_ADMIN");
  expect((await b.post(`/staff/approvals/${banB.body.id}`, { decision: "refused" })).body.code).toBe("NOT_ALLOWED");

  // Somebody who is no longer staff is an ordinary case again.
  const left = await make.staffMember("support", "Left us");
  const late = await restrict(a, left.id);
  await t.owner.query("delete from account_role where account_id = $1 and role = 'support'", [left.id]);
  expect((await approve(b, late.body.id)).body.code).toBe("WRONG_STEP");
  expect((await restrict(one, left.id)).body.status).toBe("restricted");
});
